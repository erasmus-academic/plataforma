/** Sources, respectful downloading, captures and text-fingerprint versioning. */
export const moduleInfo = { name: "sources", layer: "core" } as const;

export {
  DEFAULT_MAX_REDIRECTS,
  DEFAULT_REQUEST_TIMEOUT_MS,
  DEFAULT_ROBOTS_TIMEOUT_MS,
  type FetchLike,
  type FetchSourceInput,
  type FetchSourceResult,
  fetchSource,
  MAX_RETRY_AFTER_MS,
  MAX_ROBOTS_BYTES,
  recoverCaptureOriginal,
} from "./fetcher.ts";
export { sourceFetchJob, sourcePurgeOriginalsJob } from "./jobs.ts";
export {
  type CaptureFingerprints,
  type ContentNormalizer,
  computeFingerprints,
  type NormalizeInput,
  RAW_BYTES_NORMALIZER,
  RAW_BYTES_NORMALIZER_VERSION,
  sha256Hex,
} from "./normalizer.ts";
export { purgeOriginals } from "./purge-originals.ts";
export { DEFAULT_MIN_INTERVAL_MS, HostRateLimiter } from "./rate-limiter.ts";
export {
  CaptureNotFoundError,
  CaptureNotReviewableError,
  type CaptureRecord,
  type CaptureReviewDecision,
  type CaptureReviewRecord,
  type CaptureStatus,
  type FetchAttemptRecord,
  type FetchOutcome,
  getCapturePurge,
  getLatestCaptureReview,
  getLatestContentCapture,
  getSourceById,
  listCaptureReviews,
  listCapturesForSource,
  listFetchAttemptsForSource,
  type RegisterSourceInput,
  type RobotsStatus,
  recordCaptureReview,
  registerSource,
  type SourceKind,
  SourceNotFoundError,
  type SourceRecord,
  type SourceStatus,
  type TdmReservation,
  updateSourceStatus,
} from "./repository.ts";
export {
  type CachedRobotsEntry,
  DEFAULT_BOT_NAME,
  DEFAULT_ROBOTS_CACHE_TTL_MS,
  DEFAULT_USER_AGENT,
  evaluateRobots,
  isSoft404RobotsResponse,
  MAX_CRAWL_DELAY_SECONDS,
  type ParsedRobots,
  parseRobotsTxt,
  RobotsCache,
  type RobotsEvaluation,
  type RobotsGroup,
  type RobotsRule,
} from "./robots.ts";
export {
  detectTdmReservationFromResponse,
  hasTdmReservationHeader,
  hasTdmReservationMeta,
} from "./tdm.ts";
export {
  assertHttpUrl,
  assertSafeFetchTarget,
  type DnsLookupFn,
  InvalidSourceUrlError,
  isPrivateOrReservedIp,
  UnsafeFetchTargetError,
  type UrlSafetyOptions,
} from "./url-safety.ts";
