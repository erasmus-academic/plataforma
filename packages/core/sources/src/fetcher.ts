import { recordAuditEvent } from "@ea/audit";
import { type Db, getDb } from "@ea/db";
import { type FileStore, getFileStore, MAX_FILE_BYTES } from "@ea/files";
import { eq } from "drizzle-orm";
import { lockCaptureOriginal } from "./capture-lock.ts";
import {
  type ContentNormalizer,
  computeFingerprints,
  RAW_BYTES_NORMALIZER,
} from "./normalizer.ts";
import { DEFAULT_MIN_INTERVAL_MS, HostRateLimiter } from "./rate-limiter.ts";
import {
  CaptureNotFoundError,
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
import { hasTdmReservationHeader, hasTdmReservationMeta } from "./tdm.ts";
import {
  assertHttpUrl,
  assertSafeFetchTarget,
  type DnsLookupFn,
  UnsafeFetchTargetError,
  type UrlSafetyOptions,
} from "./url-safety.ts";

export type FetchLike = typeof fetch;
export type SleepFn = (ms: number) => Promise<void>;

export const DEFAULT_MAX_REDIRECTS = 5;
export const DEFAULT_ROBOTS_TIMEOUT_MS = 15_000;
export const DEFAULT_REQUEST_TIMEOUT_MS = 30_000;
export const MAX_ROBOTS_BYTES = 500 * 1024;
export const MAX_RETRY_AFTER_MS = 60_000;

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

const defaultSleep: SleepFn = (ms) =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

const defaultRobotsCache = new RobotsCache();
const defaultRateLimiter = new HostRateLimiter();

class ResponseTooLargeError extends Error {
  override name = "ResponseTooLargeError";
  constructor() {
    super("response exceeded maximum allowed size");
  }
}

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
  lookupAddresses?: DnsLookupFn;
  userAgent?: string;
  botName?: string;
  maxAttempts?: number;
  baseBackoffMs?: number;
  maxRedirects?: number;
  robotsTimeoutMs?: number;
  requestTimeoutMs?: number;
  maxBytes?: number;
  maxRetryAfterMs?: number;
  now?: () => number;
  sleep?: SleepFn;
} & UrlSafetyOptions;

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

function emptyResult(
  outcome: FetchOutcome,
  attempts: number,
  httpStatus: number | null = null,
): FetchSourceResult {
  return {
    outcome,
    captureId: null,
    storedNewCapture: false,
    httpStatus,
    attempts,
    fileKey: null,
    fileSha256: null,
    normalizedTextSha256: null,
    normalizerVersion: null,
  };
}

function cancelBodyQuietly(response: Response): Promise<void> {
  return response.body?.cancel().catch(() => {}) ?? Promise.resolve();
}

async function readResponseBytesLimited(
  response: Response,
  maxBytes: number,
): Promise<Uint8Array> {
  const lengthHeader = response.headers.get("content-length");
  if (lengthHeader) {
    const declared = Number(lengthHeader.trim());
    if (Number.isFinite(declared) && declared > maxBytes) {
      await cancelBodyQuietly(response);
      throw new ResponseTooLargeError();
    }
  }

  if (!response.body) {
    const buffer = new Uint8Array(await response.arrayBuffer());
    if (buffer.byteLength > maxBytes) {
      throw new ResponseTooLargeError();
    }
    return buffer;
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        throw new ResponseTooLargeError();
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return merged;
}

function parseRetryAfterMs(
  header: string | null,
  nowMs: number,
  maxMs: number,
): number | null {
  if (!header) return null;
  const trimmed = header.trim();
  const seconds = Number(trimmed);
  if (Number.isFinite(seconds) && seconds >= 0) {
    return Math.min(maxMs, Math.ceil(seconds * 1000));
  }
  const dateMs = Date.parse(trimmed);
  if (Number.isFinite(dateMs)) {
    return Math.min(maxMs, Math.max(0, dateMs - nowMs));
  }
  return null;
}

function isRetryableStatus(status: number): boolean {
  return status === 429 || (status >= 500 && status <= 599);
}

function isHtmlContentType(contentType: string | null): boolean {
  const normalized = contentType?.toLowerCase() ?? "";
  return normalized.includes("text/html") || normalized.includes("xhtml");
}

async function resolveRobots(input: {
  origin: string;
  minIntervalMs: number;
  userAgent: string;
  fetchFn: FetchLike;
  robotsCache: RobotsCache;
  rateLimiter: HostRateLimiter;
  maxRedirects: number;
  timeoutMs: number;
  allowPrivateAddresses: boolean;
  lookupAddresses?: DnsLookupFn;
  now: () => number;
}): Promise<CachedRobotsEntry> {
  const cached = input.robotsCache.get(input.origin);
  if (cached) return cached;

  const checkedAt = new Date(input.now());
  const errorEntry = (): CachedRobotsEntry => ({
    status: "error",
    parsed: null,
    rawRules: null,
    checkedAt,
  });

  let currentUrl = new URL(`${input.origin}/robots.txt`);

  for (let hop = 0; hop <= input.maxRedirects; hop++) {
    try {
      await assertSafeFetchTarget(currentUrl, {
        allowPrivateAddresses: input.allowPrivateAddresses,
        lookupAddresses: input.lookupAddresses,
      });
    } catch {
      // Do not cache transient/SSRF errors for 24 h.
      return errorEntry();
    }

    await input.rateLimiter.waitForSlot(
      currentUrl.host.toLowerCase(),
      input.minIntervalMs,
    );

    let response: Response;
    try {
      response = await input.fetchFn(currentUrl.href, {
        method: "GET",
        headers: { "user-agent": input.userAgent },
        redirect: "manual",
        signal: AbortSignal.timeout(input.timeoutMs),
      });
    } catch {
      return errorEntry();
    }

    if (REDIRECT_STATUSES.has(response.status)) {
      await cancelBodyQuietly(response);
      const location = response.headers.get("location");
      if (!location || hop >= input.maxRedirects) {
        return errorEntry();
      }
      try {
        currentUrl = new URL(location, currentUrl);
      } catch {
        return errorEntry();
      }
      continue;
    }

    if (response.status === 401 || response.status === 403) {
      await cancelBodyQuietly(response);
      const entry: CachedRobotsEntry = {
        status: "disallowed",
        parsed: null,
        rawRules: null,
        checkedAt,
      };
      input.robotsCache.set(input.origin, entry);
      return entry;
    }

    if (response.status === 404 || response.status === 410) {
      await cancelBodyQuietly(response);
      const entry: CachedRobotsEntry = {
        status: "missing",
        parsed: null,
        rawRules: null,
        checkedAt,
      };
      input.robotsCache.set(input.origin, entry);
      return entry;
    }

    // Fail closed on 429, unexpected 4xx, 5xx or non-200 2xx; never cache 24 h.
    if (response.status !== 200) {
      await cancelBodyQuietly(response);
      return errorEntry();
    }

    let rawBytes: Uint8Array;
    try {
      rawBytes = await readResponseBytesLimited(response, MAX_ROBOTS_BYTES);
    } catch {
      return errorEntry();
    }

    const body = new TextDecoder().decode(rawBytes);
    if (
      isSoft404RobotsResponse({
        status: response.status,
        finalUrl: currentUrl.href,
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
      status: "parsed",
      parsed: parseRobotsTxt(body),
      rawRules: body,
      checkedAt,
    };
    input.robotsCache.set(input.origin, entry);
    return entry;
  }

  return errorEntry();
}

type EvaluatedRobotsCheck =
  | { kind: "error"; entry: CachedRobotsEntry }
  | {
      kind: "evaluated";
      entry: CachedRobotsEntry;
      allowed: boolean;
      crawlDelaySeconds: number | null;
      persistedStatus: "allowed" | "disallowed" | "missing";
    };

async function evaluateRobotsForUrl(input: {
  url: URL;
  minIntervalMs: number;
  userAgent: string;
  botName: string;
  fetchFn: FetchLike;
  robotsCache: RobotsCache;
  rateLimiter: HostRateLimiter;
  maxRedirects: number;
  timeoutMs: number;
  allowPrivateAddresses: boolean;
  lookupAddresses?: DnsLookupFn;
  now: () => number;
}): Promise<EvaluatedRobotsCheck> {
  const entry = await resolveRobots({
    origin: input.url.origin,
    minIntervalMs: input.minIntervalMs,
    userAgent: input.userAgent,
    fetchFn: input.fetchFn,
    robotsCache: input.robotsCache,
    rateLimiter: input.rateLimiter,
    maxRedirects: input.maxRedirects,
    timeoutMs: input.timeoutMs,
    allowPrivateAddresses: input.allowPrivateAddresses,
    lookupAddresses: input.lookupAddresses,
    now: input.now,
  });

  if (entry.status === "error") {
    return { kind: "error", entry };
  }

  const pathAndQuery = `${input.url.pathname}${input.url.search}`;
  const evaluation =
    entry.status === "disallowed"
      ? { allowed: false, crawlDelaySeconds: null }
      : entry.status === "parsed" && entry.parsed
        ? evaluateRobots(entry.parsed, pathAndQuery, input.botName)
        : { allowed: true, crawlDelaySeconds: null };

  const persistedStatus = !evaluation.allowed
    ? "disallowed"
    : entry.status === "parsed"
      ? "allowed"
      : "missing";

  return {
    kind: "evaluated",
    entry,
    allowed: evaluation.allowed,
    crawlDelaySeconds: evaluation.crawlDelaySeconds,
    persistedStatus,
  };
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
      fileSha256: null,
      fileSizeBytes: null,
    })
    .returning();
  if (!row) throw new Error("capture insert returned no row");
  return row;
}

/**
 * Fetches a registered source respectfully (I1-05):
 * - refuses to download inactive (`paused`, `blocked`, `retired`) sources;
 * - validates target and redirect URLs against SSRF (private/loopback/metadata
 *   hosts blocked by default unless `allowPrivateAddresses` is set for tests);
 * - refuses to download sources with TDM reservation (records link-only `reserved`);
 * - checks and caches `robots.txt` fail-closed (including soft-404 HTML detection);
 * - follows redirects manually up to `maxRedirects`, re-evaluating `robots.txt`
 *   and per-host rate limits on every hop;
 * - identifies itself as the project bot with contact URL;
 * - uses conditional `ETag` and `Last-Modified` requests;
 * - retries transient errors (`429`, `5xx`, network) with capped backoff;
 * - enforces request timeouts and streaming byte caps before loading into RAM;
 * - computes dual fingerprints (file SHA-256 + normalized text SHA-256, AR-13);
 * - stores a new append-only capture under `captures/` only when text changed.
 */
export async function fetchSource(
  input: FetchSourceInput,
): Promise<FetchSourceResult> {
  return fetchRegisteredSource(input, "incremental");
}

/** Re-fetches the public source of a capture, keeping the previous row intact. */
export async function recoverCaptureOriginal(
  captureId: string,
  options: Omit<FetchSourceInput, "sourceId" | "targetUrl"> = {},
): Promise<FetchSourceResult> {
  const db = options.db ?? getDb();
  const [previous] = await db
    .select({
      sourceId: capture.sourceId,
      sourceUrl: capture.sourceUrl,
    })
    .from(capture)
    .where(eq(capture.id, captureId));
  if (!previous) throw new CaptureNotFoundError();

  return fetchRegisteredSource(
    {
      ...options,
      db,
      sourceId: previous.sourceId,
      targetUrl: previous.sourceUrl,
    },
    "recovery",
  );
}

async function fetchRegisteredSource(
  input: FetchSourceInput,
  mode: "incremental" | "recovery",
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
  const maxRedirects = Math.max(0, input.maxRedirects ?? DEFAULT_MAX_REDIRECTS);
  const robotsTimeoutMs = Math.max(
    1,
    input.robotsTimeoutMs ?? DEFAULT_ROBOTS_TIMEOUT_MS,
  );
  const requestTimeoutMs = Math.max(
    1,
    input.requestTimeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS,
  );
  const maxBytes = Math.max(1, input.maxBytes ?? MAX_FILE_BYTES);
  const maxRetryAfterMs = Math.max(
    0,
    input.maxRetryAfterMs ?? MAX_RETRY_AFTER_MS,
  );
  const allowPrivateAddresses = input.allowPrivateAddresses ?? false;
  const now = input.now ?? (() => Date.now());
  const sleep = input.sleep ?? defaultSleep;

  const src = await getSourceById(input.sourceId, db);
  if (!src) throw new SourceNotFoundError();

  const targetUrl = input.targetUrl ?? src.url;
  const parsedUrl = assertHttpUrl(targetUrl, { allowPrivateAddresses });
  const host = parsedUrl.host.toLowerCase();
  const startMs = now();

  // 0. Never fetch paused, blocked or retired sources.
  if (src.status !== "active") {
    await insertAttempt(db, {
      sourceId: src.id,
      targetUrl,
      host,
      outcome: "failed",
      errorCode: `SOURCE_${src.status.toUpperCase()}`,
      durationMs: now() - startMs,
    });
    return emptyResult("failed", 0);
  }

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

  // 2. Verify initial target host safety before issuing any request.
  try {
    await assertSafeFetchTarget(parsedUrl, {
      allowPrivateAddresses,
      lookupAddresses: input.lookupAddresses,
    });
  } catch (err) {
    const code =
      err instanceof UnsafeFetchTargetError
        ? "UNSAFE_TARGET"
        : "INVALID_TARGET";
    await insertAttempt(db, {
      sourceId: src.id,
      targetUrl,
      host,
      outcome: "failed",
      errorCode: code,
      durationMs: now() - startMs,
    });
    return emptyResult("failed", 0);
  }

  // 3. Check robots.txt for the initial target (fail-closed, persisted on source).
  const baseIntervalMs = Math.max(
    DEFAULT_MIN_INTERVAL_MS,
    src.minIntervalSeconds * 1000,
  );
  const initialRobots = await evaluateRobotsForUrl({
    url: parsedUrl,
    minIntervalMs: baseIntervalMs,
    userAgent,
    botName,
    fetchFn,
    robotsCache,
    rateLimiter,
    maxRedirects,
    timeoutMs: robotsTimeoutMs,
    allowPrivateAddresses,
    lookupAddresses: input.lookupAddresses,
    now,
  });

  if (initialRobots.kind === "error") {
    await db
      .update(source)
      .set({
        robotsStatus: "error",
        robotsCheckedAt: initialRobots.entry.checkedAt,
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
    return emptyResult("failed", 0);
  }

  await db
    .update(source)
    .set({
      robotsStatus: initialRobots.persistedStatus,
      robotsCheckedAt: initialRobots.entry.checkedAt,
      robotsRules: initialRobots.entry.rawRules,
    })
    .where(eq(source.id, src.id));

  if (!initialRobots.allowed) {
    await insertAttempt(db, {
      sourceId: src.id,
      targetUrl,
      host,
      outcome: "robots_disallowed",
      errorCode: "ROBOTS_DISALLOWED",
      durationMs: now() - startMs,
    });
    return emptyResult("robots_disallowed", 0);
  }

  // 4. Prepare conditional headers from the latest downloaded capture.
  const latest =
    mode === "incremental"
      ? await getLatestContentCapture(src.id, targetUrl, db)
      : null;
  const initialIntervalMs = Math.max(
    baseIntervalMs,
    (initialRobots.crawlDelaySeconds ?? 0) * 1000,
  );

  // 5. Polite fetch with manual redirects and exponential backoff retries.
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const attemptStart = now();
    let currentUrl = parsedUrl;
    let currentIntervalMs = initialIntervalMs;
    let response: Response | null = null;
    let redirectAbort: {
      outcome: FetchOutcome;
      errorCode: string;
      httpStatus: number | null;
      hopUrl: URL;
    } | null = null;
    let networkFailed = false;

    for (let hop = 0; hop <= maxRedirects; hop++) {
      const hopHost = currentUrl.host.toLowerCase();
      if (hop > 0) {
        try {
          await assertSafeFetchTarget(currentUrl, {
            allowPrivateAddresses,
            lookupAddresses: input.lookupAddresses,
          });
        } catch {
          redirectAbort = {
            outcome: "failed",
            errorCode: "UNSAFE_REDIRECT",
            httpStatus: null,
            hopUrl: currentUrl,
          };
          break;
        }

        const hopRobots = await evaluateRobotsForUrl({
          url: currentUrl,
          minIntervalMs: baseIntervalMs,
          userAgent,
          botName,
          fetchFn,
          robotsCache,
          rateLimiter,
          maxRedirects,
          timeoutMs: robotsTimeoutMs,
          allowPrivateAddresses,
          lookupAddresses: input.lookupAddresses,
          now,
        });

        if (hopRobots.kind === "error") {
          redirectAbort = {
            outcome: "failed",
            errorCode: "ROBOTS_UNAVAILABLE",
            httpStatus: null,
            hopUrl: currentUrl,
          };
          break;
        }

        if (!hopRobots.allowed) {
          redirectAbort = {
            outcome: "robots_disallowed",
            errorCode: "ROBOTS_DISALLOWED",
            httpStatus: null,
            hopUrl: currentUrl,
          };
          break;
        }

        currentIntervalMs = Math.max(
          baseIntervalMs,
          (hopRobots.crawlDelaySeconds ?? 0) * 1000,
        );
      }

      await rateLimiter.waitForSlot(hopHost, currentIntervalMs);

      const headers: Record<string, string> = {
        "user-agent": userAgent,
      };
      if (hop === 0) {
        if (latest?.etag) headers["if-none-match"] = latest.etag;
        if (latest?.lastModified) {
          headers["if-modified-since"] = latest.lastModified;
        }
      }

      let hopResponse: Response;
      try {
        hopResponse = await fetchFn(currentUrl.href, {
          method: "GET",
          headers,
          redirect: "manual",
          signal: AbortSignal.timeout(requestTimeoutMs),
        });
      } catch {
        networkFailed = true;
        break;
      }

      if (REDIRECT_STATUSES.has(hopResponse.status)) {
        await cancelBodyQuietly(hopResponse);
        const location = hopResponse.headers.get("location");
        if (!location) {
          redirectAbort = {
            outcome: "failed",
            errorCode: "REDIRECT_MISSING_LOCATION",
            httpStatus: hopResponse.status,
            hopUrl: currentUrl,
          };
          break;
        }
        if (hop >= maxRedirects) {
          redirectAbort = {
            outcome: "failed",
            errorCode: "TOO_MANY_REDIRECTS",
            httpStatus: hopResponse.status,
            hopUrl: currentUrl,
          };
          break;
        }
        try {
          currentUrl = new URL(location, currentUrl);
        } catch {
          redirectAbort = {
            outcome: "failed",
            errorCode: "INVALID_REDIRECT_URL",
            httpStatus: hopResponse.status,
            hopUrl: currentUrl,
          };
          break;
        }
        continue;
      }

      response = hopResponse;
      break;
    }

    if (redirectAbort) {
      await insertAttempt(db, {
        sourceId: src.id,
        targetUrl: redirectAbort.hopUrl.href,
        host: redirectAbort.hopUrl.host.toLowerCase(),
        outcome: redirectAbort.outcome,
        httpStatus: redirectAbort.httpStatus,
        attemptNumber: attempt,
        errorCode: redirectAbort.errorCode,
        durationMs: now() - attemptStart,
      });
      return emptyResult(
        redirectAbort.outcome,
        attempt,
        redirectAbort.httpStatus,
      );
    }

    if (networkFailed || !response) {
      const hasMore = attempt < maxAttempts;
      await insertAttempt(db, {
        sourceId: src.id,
        targetUrl: currentUrl.href,
        host: currentUrl.host.toLowerCase(),
        outcome: hasMore ? "retryable_error" : "failed",
        attemptNumber: attempt,
        errorCode: "NETWORK_ERROR",
        durationMs: now() - attemptStart,
      });
      if (hasMore) {
        await sleep(
          Math.min(maxRetryAfterMs, baseBackoffMs * 2 ** (attempt - 1)),
        );
        continue;
      }
      return emptyResult("failed", attempt);
    }

    const finalHost = currentUrl.host.toLowerCase();

    if (response.status === 304) {
      await cancelBodyQuietly(response);
      const outcome = mode === "recovery" ? "failed" : "not_modified";
      await insertAttempt(db, {
        sourceId: src.id,
        targetUrl: currentUrl.href,
        host: finalHost,
        outcome,
        httpStatus: 304,
        attemptNumber: attempt,
        captureId: latest?.id ?? null,
        durationMs: now() - attemptStart,
      });
      return {
        outcome,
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
      await cancelBodyQuietly(response);
      const hasMore = attempt < maxAttempts;
      await insertAttempt(db, {
        sourceId: src.id,
        targetUrl: currentUrl.href,
        host: finalHost,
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
          maxRetryAfterMs,
        );
        const exponential = Math.min(
          maxRetryAfterMs,
          baseBackoffMs * 2 ** (attempt - 1),
        );
        await sleep(Math.max(exponential, retryAfter ?? 0));
        continue;
      }
      return emptyResult("failed", attempt, response.status);
    }

    if (response.status === 404 || response.status === 410) {
      await cancelBodyQuietly(response);
      const unavailableCapture = await recordNonContentCapture(db, {
        sourceId: src.id,
        sourceUrl: targetUrl,
        status: "unavailable",
        httpStatus: response.status,
      });
      await insertAttempt(db, {
        sourceId: src.id,
        targetUrl: currentUrl.href,
        host: finalHost,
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
      await cancelBodyQuietly(response);
      await insertAttempt(db, {
        sourceId: src.id,
        targetUrl: currentUrl.href,
        host: finalHost,
        outcome: "failed",
        httpStatus: response.status,
        attemptNumber: attempt,
        errorCode: `HTTP_${response.status}`,
        durationMs: now() - attemptStart,
      });
      return emptyResult("failed", attempt, response.status);
    }

    // 6. Check TDM reservation HTTP header BEFORE reading the body into RAM.
    if (hasTdmReservationHeader(response.headers)) {
      await cancelBodyQuietly(response);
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
        targetUrl: currentUrl.href,
        host: finalHost,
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

    // 7. Stream body with a hard byte cap before checking HTML TDM meta and hashing.
    let bytes: Uint8Array;
    try {
      bytes = await readResponseBytesLimited(response, maxBytes);
    } catch (err) {
      const errorCode =
        err instanceof ResponseTooLargeError
          ? "RESPONSE_TOO_LARGE"
          : "BODY_READ_ERROR";
      await insertAttempt(db, {
        sourceId: src.id,
        targetUrl: currentUrl.href,
        host: finalHost,
        outcome: "failed",
        httpStatus: response.status,
        attemptNumber: attempt,
        errorCode,
        durationMs: now() - attemptStart,
      });
      return emptyResult("failed", attempt, response.status);
    }

    const contentType = response.headers.get("content-type");
    if (
      isHtmlContentType(contentType) &&
      hasTdmReservationMeta(new TextDecoder().decode(bytes))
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
        targetUrl: currentUrl.href,
        host: finalHost,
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

    // 8. Compute dual fingerprints (AR-13) and only store when text changed.
    const fingerprints = await computeFingerprints(
      { bytes, contentType, url: currentUrl.href },
      normalizer,
    );

    if (
      latest &&
      latest.normalizedTextSha256 === fingerprints.normalizedTextSha256
    ) {
      await insertAttempt(db, {
        sourceId: src.id,
        targetUrl: currentUrl.href,
        host: finalHost,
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

    // 9. Store bytes in the dedicated captures/ space and insert append-only capture.
    const fileKey = `captures/${fingerprints.fileSha256}`;
    const etag = response.headers.get("etag");
    const lastModified = response.headers.get("last-modified");

    const created = await db.transaction(async (tx) => {
      await lockCaptureOriginal(tx, fileKey);
      const storedKey = await files.put(bytes, { space: "captures" });
      if (storedKey !== fileKey)
        throw new Error("stored original key mismatch");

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
        targetUrl: currentUrl.href,
        host: finalHost,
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
