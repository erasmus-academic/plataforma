import { recordAuditEvent } from "@ea/audit";
import { type Db, type DbTransaction, getDb } from "@ea/db";
import { type FileStore, getFileStore, MAX_FILE_BYTES } from "@ea/files";
import { eq } from "drizzle-orm";
import { lockCaptureOriginal } from "./capture-lock.ts";
import {
  buildSafeRequestHeaders,
  cancelBodyQuietly,
  DEFAULT_MAX_REDIRECTS,
  DEFAULT_REQUEST_TIMEOUT_MS,
  DEFAULT_ROBOTS_TIMEOUT_MS,
  defaultRateLimiter,
  defaultRobotsCache,
  defaultSleep,
  evaluateRobotsForUrl,
  type FetchLike,
  isHtmlContentType,
  isRetryableStatus,
  MAX_RETRY_AFTER_MS,
  MAX_ROBOTS_BYTES,
  parseRetryAfterMs,
  REDIRECT_STATUSES,
  REDIRECT_TO_GET_STATUSES,
  ResponseTooLargeError,
  readResponseBytesLimited,
  type SleepFn,
} from "./http-polite.ts";
import {
  type ContentNormalizer,
  computeFingerprints,
  RAW_BYTES_NORMALIZER,
  RAW_BYTES_NORMALIZER_VERSION,
} from "./normalizer.ts";
import {
  DEFAULT_MIN_INTERVAL_MS,
  type HostRateLimiter,
} from "./rate-limiter.ts";
import {
  CaptureNotFoundError,
  type CaptureRecord,
  type FetchOutcome,
  getLatestContentCapture,
  getSourceById,
  SourceNotFoundError,
} from "./repository.ts";
import {
  DEFAULT_BOT_NAME,
  DEFAULT_USER_AGENT,
  type RobotsCache,
} from "./robots.ts";
import { capture, fetchAttempt, source } from "./schema.ts";
import { hasTdmReservationHeader, hasTdmReservationMeta } from "./tdm.ts";
import {
  assertHttpUrl,
  assertSafeFetchTarget,
  BlockedFetchHostError,
  type DnsLookupFn,
  UnsafeFetchTargetError,
  type UrlSafetyOptions,
} from "./url-safety.ts";

export {
  DEFAULT_MAX_REDIRECTS,
  DEFAULT_REQUEST_TIMEOUT_MS,
  DEFAULT_ROBOTS_TIMEOUT_MS,
  type FetchLike,
  MAX_RETRY_AFTER_MS,
  MAX_ROBOTS_BYTES,
  type SleepFn,
};

export type FetchSourceInput = {
  sourceId: string;
  /** Optional canonical URL within the source (defaults to `source.url`). */
  targetUrl?: string;
  /**
   * Optional HTTP endpoint URL when POSTing form data while keeping
   * `targetUrl` as the canonical capture URL stored in `sources.capture`.
   */
  requestUrl?: string;
  /** HTTP method for the fetch request (defaults to `"GET"`). */
  method?: "GET" | "POST";
  /** Optional body for `POST` form requests (`application/x-www-form-urlencoded`). */
  requestBody?: string;
  /**
   * Optional extra request headers (e.g. `content-type` or technical `cookie`).
   * `user-agent` is always controlled by the respectful fetcher, and `cookie`
   * is never forwarded across origins on redirect.
   */
  requestHeaders?: Record<string, string>;
  /** Optional connector floor on minimum host spacing in seconds. */
  minIntervalSeconds?: number;
  /** Connector extension point for content-based change detection (AR-13). */
  normalizer?: ContentNormalizer;
  /** Require a complete PDF and a normalized text fingerprint to capture it. */
  requireGuidePdf?: boolean;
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

async function insertAttempt(
  db: Db | DbTransaction,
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
  db: Db | DbTransaction,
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

/** Persists the same link-only veto for declared, bootstrap and guide reservations. */
export async function recordTdmReservation(
  db: Db,
  input: {
    sourceId: string;
    sourceUrl: string;
    requestUrl: string;
    requestHost?: string;
    httpStatus: number | null;
    attempts: number;
    durationMs: number;
  },
): Promise<FetchSourceResult> {
  const reservedCapture = await db.transaction(async (tx) => {
    if (input.httpStatus !== null) {
      await tx
        .update(source)
        .set({ tdmReservation: "reserved" })
        .where(eq(source.id, input.sourceId));
    }
    const row = await recordNonContentCapture(tx, {
      sourceId: input.sourceId,
      sourceUrl: input.sourceUrl,
      status: "reserved",
      httpStatus: input.httpStatus,
    });
    await insertAttempt(tx, {
      sourceId: input.sourceId,
      targetUrl: input.requestUrl,
      host: input.requestHost ?? new URL(input.requestUrl).host.toLowerCase(),
      outcome: "reserved",
      httpStatus: input.httpStatus,
      attemptNumber: input.attempts || 1,
      captureId: row.id,
      errorCode: "TDM_RESERVED",
      durationMs: input.durationMs,
    });
    return row;
  });
  return {
    ...emptyResult("reserved", input.attempts, input.httpStatus),
    captureId: reservedCapture.id,
    storedNewCapture: true,
  };
}

function hasPdfHeader(bytes: Uint8Array): boolean {
  return /^\s*%PDF-\d\.\d[\t \r\n]/.test(
    new TextDecoder().decode(bytes.subarray(0, 1024)),
  );
}

function hasCompletePdfEnvelope(bytes: Uint8Array): boolean {
  if (!hasPdfHeader(bytes)) return false;
  // PDF.js can recover text even when the final cross-reference or EOF is lost.
  const decoder = new TextDecoder();
  const tail = decoder.decode(bytes.subarray(-1024));
  const trailer =
    /(?:^|[\r\n])startxref[\t \r\n]+(\d+)[\t \r\n]+%%EOF[\t \r\n]*$/.exec(tail);
  if (!trailer) return false;
  const xrefOffset = Number(trailer[1]);
  if (!Number.isSafeInteger(xrefOffset) || xrefOffset >= bytes.length) {
    return false;
  }
  // startxref points to a table or to the indirect object of an xref stream.
  return /^(?:xref[\t \r\n]|\d+[\t \r\n]+\d+[\t \r\n]+obj[\t \r\n<])/.test(
    decoder.decode(bytes.subarray(xrefOffset, xrefOffset + 64)),
  );
}

/** Call after the normal MIME-based check on a body read under the HTTP byte cap. */
export function hasMislabeledTdmReservation(
  bytes: Uint8Array,
  contentType: string | null,
): boolean {
  return (
    !isHtmlContentType(contentType) &&
    !hasCompletePdfEnvelope(bytes) &&
    hasTdmReservationMeta(new TextDecoder().decode(bytes))
  );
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
 * - uses conditional `ETag` and `Last-Modified` requests on `GET`;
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
  const method = input.method ?? "GET";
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
  const blockedHosts = input.blockedHosts;
  const now = input.now ?? (() => Date.now());
  const sleep = input.sleep ?? defaultSleep;

  const src = await getSourceById(input.sourceId, db);
  if (!src) throw new SourceNotFoundError();

  const targetUrl = input.targetUrl ?? src.url;
  const requestUrl = input.requestUrl ?? targetUrl;
  const parsedTargetUrl = assertHttpUrl(targetUrl, { allowPrivateAddresses });
  const parsedUrl = assertHttpUrl(requestUrl, { allowPrivateAddresses });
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
    return recordTdmReservation(db, {
      sourceId: src.id,
      sourceUrl: targetUrl,
      requestUrl: targetUrl,
      requestHost: host,
      httpStatus: null,
      attempts: 0,
      durationMs: now() - startMs,
    });
  }

  // 2. Verify initial target and request host safety before issuing any request.
  try {
    await assertSafeFetchTarget(parsedTargetUrl, {
      allowPrivateAddresses,
      blockedHosts,
      lookupAddresses: input.lookupAddresses,
    });
    if (parsedUrl.href !== parsedTargetUrl.href) {
      await assertSafeFetchTarget(parsedUrl, {
        allowPrivateAddresses,
        blockedHosts,
        lookupAddresses: input.lookupAddresses,
      });
    }
  } catch (err) {
    const code =
      err instanceof BlockedFetchHostError
        ? "BLOCKED_HOST"
        : err instanceof UnsafeFetchTargetError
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
    (input.minIntervalSeconds ?? 0) * 1000,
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
    blockedHosts,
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
    let currentMethod: "GET" | "POST" = method;
    let currentBody = method === "POST" ? input.requestBody : undefined;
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
            blockedHosts,
            lookupAddresses: input.lookupAddresses,
          });
        } catch (err) {
          redirectAbort = {
            outcome: "failed",
            errorCode:
              err instanceof BlockedFetchHostError
                ? "BLOCKED_HOST"
                : "UNSAFE_REDIRECT",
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
          blockedHosts,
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

      const sameOrigin = currentUrl.origin === parsedUrl.origin;
      const headers = buildSafeRequestHeaders({
        userAgent,
        extraHeaders: input.requestHeaders,
        method: currentMethod,
        sameOrigin,
      });
      if (hop === 0 && currentMethod === "GET") {
        if (latest?.etag) headers["if-none-match"] = latest.etag;
        if (latest?.lastModified) {
          headers["if-modified-since"] = latest.lastModified;
        }
      }

      let hopResponse: Response;
      try {
        hopResponse = await rateLimiter.request(
          hopHost,
          currentIntervalMs,
          () =>
            fetchFn(currentUrl.href, {
              method: currentMethod,
              headers,
              body: currentMethod === "POST" ? currentBody : undefined,
              redirect: "manual",
              signal: AbortSignal.timeout(requestTimeoutMs),
            }),
        );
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
        if (REDIRECT_TO_GET_STATUSES.has(hopResponse.status)) {
          currentMethod = "GET";
          currentBody = undefined;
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

    const httpStatus = response.status;
    const reserveResponse = () =>
      recordTdmReservation(db, {
        sourceId: src.id,
        sourceUrl: targetUrl,
        requestUrl: currentUrl.href,
        httpStatus,
        attempts: attempt,
        durationMs: now() - attemptStart,
      });

    // 6. Check TDM reservation HTTP header BEFORE reading the body into RAM.
    if (hasTdmReservationHeader(response.headers)) {
      await cancelBodyQuietly(response);
      return reserveResponse();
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
      (isHtmlContentType(contentType) &&
        hasTdmReservationMeta(new TextDecoder().decode(bytes))) ||
      (input.requireGuidePdf && hasMislabeledTdmReservation(bytes, contentType))
    ) {
      return reserveResponse();
    }

    // 8. Require a complete PDF and usable AR-13 text when the connector opts in.
    const invalidPdf =
      input.requireGuidePdf &&
      (response.status === 206 || !hasCompletePdfEnvelope(bytes));
    const fingerprints = invalidPdf
      ? null
      : await computeFingerprints(
          { bytes, contentType, url: currentUrl.href },
          normalizer,
        );
    if (
      !fingerprints ||
      (input.requireGuidePdf &&
        fingerprints.normalizerVersion === RAW_BYTES_NORMALIZER_VERSION)
    ) {
      await insertAttempt(db, {
        sourceId: src.id,
        targetUrl: currentUrl.href,
        host: finalHost,
        outcome: "failed",
        httpStatus: response.status,
        attemptNumber: attempt,
        errorCode: "INVALID_GUIDE_PDF",
        durationMs: now() - attemptStart,
      });
      return emptyResult("failed", attempt, response.status);
    }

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
