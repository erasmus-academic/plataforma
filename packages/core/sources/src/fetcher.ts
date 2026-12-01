import { recordAuditEvent } from "@ea/audit";
import { type Db, getDb } from "@ea/db";
import { type FileStore, getFileStore } from "@ea/files";
import { eq } from "drizzle-orm";
import {
  type ContentNormalizer,
  computeFingerprints,
  RAW_BYTES_NORMALIZER,
} from "./normalizer.ts";
import { DEFAULT_MIN_INTERVAL_MS, HostRateLimiter } from "./rate-limiter.ts";
import {
  assertHttpUrl,
  type CaptureRecord,
  type FetchOutcome,
  getLatestContentCapture,
  getSourceById,
  SourceNotFoundError,
} from "./repository.ts";
import {
  type CachedRobotsEntry,
  DEFAULT_BOT_NAME,
  DEFAULT_USER_AGENT,
  evaluateRobots,
  isSoft404RobotsResponse,
  parseRobotsTxt,
  RobotsCache,
} from "./robots.ts";
import { capture, fetchAttempt, source } from "./schema.ts";
import { detectTdmReservationFromResponse } from "./tdm.ts";

export type FetchLike = typeof fetch;
export type SleepFn = (ms: number) => Promise<void>;

const defaultSleep: SleepFn = (ms) =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

const defaultRobotsCache = new RobotsCache();
const defaultRateLimiter = new HostRateLimiter();

export type FetchSourceInput = {
  sourceId: string;
  /** Optional specific URL within the source (defaults to `source.url`). */
  targetUrl?: string;
  /** Connector extension point for content-based change detection (AR-13). */
  normalizer?: ContentNormalizer;
  /** Injectable dependencies for deterministic tests. */
  files?: FileStore;
  db?: Db;
  fetchFn?: FetchLike;
  robotsCache?: RobotsCache;
  rateLimiter?: HostRateLimiter;
  userAgent?: string;
  botName?: string;
  maxAttempts?: number;
  baseBackoffMs?: number;
  now?: () => number;
  sleep?: SleepFn;
};

export type FetchSourceResult = {
  outcome: FetchOutcome;
  captureId: string | null;
  storedNewCapture: boolean;
  httpStatus: number | null;
  attempts: number;
  fileKey: string | null;
  fileSha256: string | null;
  normalizedTextSha256: string | null;
  normalizerVersion: string | null;
};

function parseRetryAfterMs(
  header: string | null,
  nowMs: number,
): number | null {
  if (!header) return null;
  const trimmed = header.trim();
  const seconds = Number(trimmed);
  if (Number.isFinite(seconds) && seconds >= 0) {
    return Math.ceil(seconds * 1000);
  }
  const dateMs = Date.parse(trimmed);
  if (Number.isFinite(dateMs)) {
    return Math.max(0, dateMs - nowMs);
  }
  return null;
}

function isRetryableStatus(status: number): boolean {
  return status === 429 || (status >= 500 && status <= 599);
}

async function resolveRobots(input: {
  origin: string;
  host: string;
  minIntervalMs: number;
  userAgent: string;
  fetchFn: FetchLike;
  robotsCache: RobotsCache;
  rateLimiter: HostRateLimiter;
  now: () => number;
}): Promise<CachedRobotsEntry> {
  const cached = input.robotsCache.get(input.origin);
  if (cached) return cached;

  const robotsUrl = `${input.origin}/robots.txt`;
  await input.rateLimiter.waitForSlot(input.host, input.minIntervalMs);
  const checkedAt = new Date(input.now());

  let response: Response;
  try {
    response = await input.fetchFn(robotsUrl, {
      method: "GET",
      headers: { "user-agent": input.userAgent },
      redirect: "follow",
    });
  } catch {
    const entry: CachedRobotsEntry = {
      status: "error",
      parsed: null,
      rawRules: null,
      checkedAt,
    };
    input.robotsCache.set(input.origin, entry);
    return entry;
  }

  if (response.status === 401 || response.status === 403) {
    const entry: CachedRobotsEntry = {
      status: "disallowed",
      parsed: null,
      rawRules: null,
      checkedAt,
    };
    input.robotsCache.set(input.origin, entry);
    return entry;
  }

  if (response.status >= 500) {
    const entry: CachedRobotsEntry = {
      status: "error",
      parsed: null,
      rawRules: null,
      checkedAt,
    };
    input.robotsCache.set(input.origin, entry);
    return entry;
  }

  const body = await response.text();
  if (
    isSoft404RobotsResponse({
      status: response.status,
      finalUrl: response.url || robotsUrl,
      contentType: response.headers.get("content-type"),
      body,
    })
  ) {
    const entry: CachedRobotsEntry = {
      status: "missing",
      parsed: null,
      rawRules: null,
      checkedAt,
    };
    input.robotsCache.set(input.origin, entry);
    return entry;
  }

  const entry: CachedRobotsEntry = {
    status: "missing",
    parsed: parseRobotsTxt(body),
    rawRules: body,
    checkedAt,
  };
  input.robotsCache.set(input.origin, entry);
  return entry;
}

async function insertAttempt(
  db: Db,
  values: {
    sourceId: string;
    targetUrl: string;
    host: string;
    outcome: FetchOutcome;
    httpStatus?: number | null;
    attemptNumber?: number;
    captureId?: string | null;
    errorCode?: string | null;
    durationMs: number;
  },
): Promise<void> {
  await db.insert(fetchAttempt).values({
    sourceId: values.sourceId,
    targetUrl: values.targetUrl,
    host: values.host,
    outcome: values.outcome,
    httpStatus: values.httpStatus ?? null,
    attemptNumber: values.attemptNumber ?? 1,
    captureId: values.captureId ?? null,
    errorCode: values.errorCode ?? null,
    durationMs: Math.max(0, Math.round(values.durationMs)),
  });
}

async function recordNonContentCapture(
  db: Db,
  input: {
    sourceId: string;
    sourceUrl: string;
    status: "reserved" | "unavailable";
    httpStatus: number | null;
  },
): Promise<CaptureRecord> {
  const [row] = await db
    .insert(capture)
    .values({
      sourceId: input.sourceId,
      sourceUrl: input.sourceUrl,
      status: input.status,
      httpStatus: input.httpStatus,
      fileKey: null,
    })
    .returning();
  if (!row) throw new Error("capture insert returned no row");
  return row;
}

/**
 * Fetches a registered source respectfully (I1-05):
 * - refuses to download sources with TDM reservation (records link-only `reserved`);
 * - checks and caches `robots.txt` (including soft-404 HTML detection);
 * - identifies itself as the project bot with contact URL;
 * - rate-limits per host (default 1 req / 5 s, honoring Crawl-delay);
 * - uses conditional `ETag` and `Last-Modified` requests;
 * - retries transient errors (`429`, `5xx`, network) with exponential backoff;
 * - computes dual fingerprints (file SHA-256 + normalized text SHA-256, AR-13);
 * - stores a new capture under `captures/` only when the normalized text changes.
 */
export async function fetchSource(
  input: FetchSourceInput,
): Promise<FetchSourceResult> {
  const db = input.db ?? getDb();
  const files = input.files ?? getFileStore();
  const fetchFn = input.fetchFn ?? fetch;
  const robotsCache = input.robotsCache ?? defaultRobotsCache;
  const rateLimiter = input.rateLimiter ?? defaultRateLimiter;
  const userAgent = input.userAgent ?? DEFAULT_USER_AGENT;
  const botName = input.botName ?? DEFAULT_BOT_NAME;
  const normalizer = input.normalizer ?? RAW_BYTES_NORMALIZER;
  const maxAttempts = Math.max(1, input.maxAttempts ?? 3);
  const baseBackoffMs = Math.max(0, input.baseBackoffMs ?? 1_000);
  const now = input.now ?? (() => Date.now());
  const sleep = input.sleep ?? defaultSleep;

  const src = await getSourceById(input.sourceId, db);
  if (!src) throw new SourceNotFoundError();

  const targetUrl = input.targetUrl ?? src.url;
  const parsedUrl = assertHttpUrl(targetUrl);
  const host = parsedUrl.host.toLowerCase();
  const pathAndQuery = `${parsedUrl.pathname}${parsedUrl.search}`;
  const startMs = now();

  // 1. Respect declared TDM reservation before making any HTTP request.
  if (src.tdmReservation === "reserved") {
    const reservedCapture = await recordNonContentCapture(db, {
      sourceId: src.id,
      sourceUrl: targetUrl,
      status: "reserved",
      httpStatus: null,
    });
    await insertAttempt(db, {
      sourceId: src.id,
      targetUrl,
      host,
      outcome: "reserved",
      captureId: reservedCapture.id,
      errorCode: "TDM_RESERVED",
      durationMs: now() - startMs,
    });
    return {
      outcome: "reserved",
      captureId: reservedCapture.id,
      storedNewCapture: true,
      httpStatus: null,
      attempts: 0,
      fileKey: null,
      fileSha256: null,
      normalizedTextSha256: null,
      normalizerVersion: null,
    };
  }

  // 2. Check robots.txt (cached per origin and persisted on sources.source).
  const baseIntervalMs = Math.max(
    DEFAULT_MIN_INTERVAL_MS,
    src.minIntervalSeconds * 1000,
  );
  const robotsEntry = await resolveRobots({
    origin: parsedUrl.origin,
    host,
    minIntervalMs: baseIntervalMs,
    userAgent,
    fetchFn,
    robotsCache,
    rateLimiter,
    now,
  });

  if (robotsEntry.status === "error") {
    await db
      .update(source)
      .set({
        robotsStatus: "error",
        robotsCheckedAt: robotsEntry.checkedAt,
      })
      .where(eq(source.id, src.id));
    await insertAttempt(db, {
      sourceId: src.id,
      targetUrl,
      host,
      outcome: "failed",
      errorCode: "ROBOTS_UNAVAILABLE",
      durationMs: now() - startMs,
    });
    return {
      outcome: "failed",
      captureId: null,
      storedNewCapture: false,
      httpStatus: null,
      attempts: 0,
      fileKey: null,
      fileSha256: null,
      normalizedTextSha256: null,
      normalizerVersion: null,
    };
  }

  const evaluation =
    robotsEntry.status === "disallowed"
      ? { allowed: false, crawlDelaySeconds: null }
      : robotsEntry.parsed
        ? evaluateRobots(robotsEntry.parsed, pathAndQuery, botName)
        : { allowed: true, crawlDelaySeconds: null };

  const persistedRobotsStatus = !evaluation.allowed
    ? "disallowed"
    : robotsEntry.parsed
      ? "allowed"
      : "missing";

  await db
    .update(source)
    .set({
      robotsStatus: persistedRobotsStatus,
      robotsCheckedAt: robotsEntry.checkedAt,
      robotsRules: robotsEntry.rawRules,
    })
    .where(eq(source.id, src.id));

  if (!evaluation.allowed) {
    await insertAttempt(db, {
      sourceId: src.id,
      targetUrl,
      host,
      outcome: "robots_disallowed",
      errorCode: "ROBOTS_DISALLOWED",
      durationMs: now() - startMs,
    });
    return {
      outcome: "robots_disallowed",
      captureId: null,
      storedNewCapture: false,
      httpStatus: null,
      attempts: 0,
      fileKey: null,
      fileSha256: null,
      normalizedTextSha256: null,
      normalizerVersion: null,
    };
  }

  // 3. Prepare conditional headers from the latest capture with content.
  const latest = await getLatestContentCapture(src.id, targetUrl, db);
  const requestHeaders: Record<string, string> = {
    "user-agent": userAgent,
  };
  if (latest?.etag) requestHeaders["if-none-match"] = latest.etag;
  if (latest?.lastModified) {
    requestHeaders["if-modified-since"] = latest.lastModified;
  }

  const effectiveIntervalMs = Math.max(
    baseIntervalMs,
    (evaluation.crawlDelaySeconds ?? 0) * 1000,
  );

  // 4. Polite fetch with exponential backoff retries on transient errors.
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const attemptStart = now();
    await rateLimiter.waitForSlot(host, effectiveIntervalMs);

    let response: Response;
    try {
      response = await fetchFn(targetUrl, {
        method: "GET",
        headers: requestHeaders,
        redirect: "follow",
      });
    } catch {
      const hasMore = attempt < maxAttempts;
      await insertAttempt(db, {
        sourceId: src.id,
        targetUrl,
        host,
        outcome: hasMore ? "retryable_error" : "failed",
        attemptNumber: attempt,
        errorCode: "NETWORK_ERROR",
        durationMs: now() - attemptStart,
      });
      if (hasMore) {
        await sleep(baseBackoffMs * 2 ** (attempt - 1));
        continue;
      }
      return {
        outcome: "failed",
        captureId: null,
        storedNewCapture: false,
        httpStatus: null,
        attempts: attempt,
        fileKey: null,
        fileSha256: null,
        normalizedTextSha256: null,
        normalizerVersion: null,
      };
    }

    if (response.status === 304) {
      await insertAttempt(db, {
        sourceId: src.id,
        targetUrl,
        host,
        outcome: "not_modified",
        httpStatus: 304,
        attemptNumber: attempt,
        captureId: latest?.id ?? null,
        durationMs: now() - attemptStart,
      });
      return {
        outcome: "not_modified",
        captureId: latest?.id ?? null,
        storedNewCapture: false,
        httpStatus: 304,
        attempts: attempt,
        fileKey: latest?.fileKey ?? null,
        fileSha256: latest?.fileSha256 ?? null,
        normalizedTextSha256: latest?.normalizedTextSha256 ?? null,
        normalizerVersion: latest?.normalizerVersion ?? null,
      };
    }

    if (isRetryableStatus(response.status)) {
      const hasMore = attempt < maxAttempts;
      await insertAttempt(db, {
        sourceId: src.id,
        targetUrl,
        host,
        outcome: hasMore ? "retryable_error" : "failed",
        httpStatus: response.status,
        attemptNumber: attempt,
        errorCode: `HTTP_${response.status}`,
        durationMs: now() - attemptStart,
      });
      if (hasMore) {
        const retryAfter = parseRetryAfterMs(
          response.headers.get("retry-after"),
          now(),
        );
        const backoff = Math.max(
          baseBackoffMs * 2 ** (attempt - 1),
          retryAfter ?? 0,
        );
        await sleep(backoff);
        continue;
      }
      return {
        outcome: "failed",
        captureId: null,
        storedNewCapture: false,
        httpStatus: response.status,
        attempts: attempt,
        fileKey: null,
        fileSha256: null,
        normalizedTextSha256: null,
        normalizerVersion: null,
      };
    }

    if (response.status === 404 || response.status === 410) {
      const unavailableCapture = await recordNonContentCapture(db, {
        sourceId: src.id,
        sourceUrl: targetUrl,
        status: "unavailable",
        httpStatus: response.status,
      });
      await insertAttempt(db, {
        sourceId: src.id,
        targetUrl,
        host,
        outcome: "unavailable",
        httpStatus: response.status,
        attemptNumber: attempt,
        captureId: unavailableCapture.id,
        errorCode: `HTTP_${response.status}`,
        durationMs: now() - attemptStart,
      });
      return {
        outcome: "unavailable",
        captureId: unavailableCapture.id,
        storedNewCapture: true,
        httpStatus: response.status,
        attempts: attempt,
        fileKey: null,
        fileSha256: null,
        normalizedTextSha256: null,
        normalizerVersion: null,
      };
    }

    if (response.status < 200 || response.status >= 300) {
      await insertAttempt(db, {
        sourceId: src.id,
        targetUrl,
        host,
        outcome: "failed",
        httpStatus: response.status,
        attemptNumber: attempt,
        errorCode: `HTTP_${response.status}`,
        durationMs: now() - attemptStart,
      });
      return {
        outcome: "failed",
        captureId: null,
        storedNewCapture: false,
        httpStatus: response.status,
        attempts: attempt,
        fileKey: null,
        fileSha256: null,
        normalizedTextSha256: null,
        normalizerVersion: null,
      };
    }

    // 5. Successful 2xx response: check machine-readable TDM reservation first.
    const bytes = new Uint8Array(await response.arrayBuffer());
    const contentType = response.headers.get("content-type");
    if (
      detectTdmReservationFromResponse(response.headers, contentType, bytes)
    ) {
      await db
        .update(source)
        .set({ tdmReservation: "reserved" })
        .where(eq(source.id, src.id));
      const reservedCapture = await recordNonContentCapture(db, {
        sourceId: src.id,
        sourceUrl: targetUrl,
        status: "reserved",
        httpStatus: response.status,
      });
      await insertAttempt(db, {
        sourceId: src.id,
        targetUrl,
        host,
        outcome: "reserved",
        httpStatus: response.status,
        attemptNumber: attempt,
        captureId: reservedCapture.id,
        errorCode: "TDM_RESERVED",
        durationMs: now() - attemptStart,
      });
      return {
        outcome: "reserved",
        captureId: reservedCapture.id,
        storedNewCapture: true,
        httpStatus: response.status,
        attempts: attempt,
        fileKey: null,
        fileSha256: null,
        normalizedTextSha256: null,
        normalizerVersion: null,
      };
    }

    // 6. Compute dual fingerprints (AR-13) and only store when text changed.
    const fingerprints = await computeFingerprints(
      { bytes, contentType, url: targetUrl },
      normalizer,
    );

    if (
      latest &&
      latest.normalizedTextSha256 === fingerprints.normalizedTextSha256
    ) {
      await insertAttempt(db, {
        sourceId: src.id,
        targetUrl,
        host,
        outcome: "unchanged",
        httpStatus: response.status,
        attemptNumber: attempt,
        captureId: latest.id,
        durationMs: now() - attemptStart,
      });
      return {
        outcome: "unchanged",
        captureId: latest.id,
        storedNewCapture: false,
        httpStatus: response.status,
        attempts: attempt,
        fileKey: latest.fileKey,
        fileSha256: fingerprints.fileSha256,
        normalizedTextSha256: fingerprints.normalizedTextSha256,
        normalizerVersion: fingerprints.normalizerVersion,
      };
    }

    // 7. Store bytes in the dedicated captures/ space and insert immutable capture.
    const fileKey = await files.put(bytes, { space: "captures" });
    const etag = response.headers.get("etag");
    const lastModified = response.headers.get("last-modified");

    const created = await db.transaction(async (tx) => {
      const [row] = await tx
        .insert(capture)
        .values({
          sourceId: src.id,
          sourceUrl: targetUrl,
          status: "downloaded",
          httpStatus: response.status,
          contentType,
          fileSha256: fingerprints.fileSha256,
          fileSizeBytes: bytes.byteLength,
          fileKey,
          normalizedTextSha256: fingerprints.normalizedTextSha256,
          normalizerVersion: fingerprints.normalizerVersion,
          etag,
          lastModified,
        })
        .returning();
      if (!row) throw new Error("capture insert returned no row");

      await tx.insert(fetchAttempt).values({
        sourceId: src.id,
        targetUrl,
        host,
        outcome: "downloaded",
        httpStatus: response.status,
        attemptNumber: attempt,
        captureId: row.id,
        durationMs: Math.max(0, Math.round(now() - attemptStart)),
      });

      await recordAuditEvent(
        {
          actorUserId: null,
          action: "source.capture_created",
          subjectType: "capture",
          subjectId: row.id,
          metadata: {
            sourceId: src.id,
            status: "downloaded",
          },
        },
        tx,
      );

      return row;
    });

    return {
      outcome: "downloaded",
      captureId: created.id,
      storedNewCapture: true,
      httpStatus: response.status,
      attempts: attempt,
      fileKey,
      fileSha256: fingerprints.fileSha256,
      normalizedTextSha256: fingerprints.normalizedTextSha256,
      normalizerVersion: fingerprints.normalizerVersion,
    };
  }

  throw new Error("unreachable fetch retry state");
}
