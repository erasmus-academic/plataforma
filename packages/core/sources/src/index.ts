/** Sources, respectful downloading, captures and text-fingerprint versioning. */
export const moduleInfo = { name: "sources", layer: "core" } as const;

export {
  type FetchLike,
  type FetchSourceInput,
  type FetchSourceResult,
  fetchSource,
} from "./fetcher.ts";
export { sourceFetchJob } from "./jobs.ts";
export {
  type CaptureFingerprints,
  type ContentNormalizer,
  computeFingerprints,
  type NormalizeInput,
  RAW_BYTES_NORMALIZER,
  RAW_BYTES_NORMALIZER_VERSION,
  sha256Hex,
} from "./normalizer.ts";
export { DEFAULT_MIN_INTERVAL_MS, HostRateLimiter } from "./rate-limiter.ts";
export {
  assertHttpUrl,
  CaptureNotFoundError,
  type CaptureRecord,
  type CaptureReviewDecision,
  type CaptureReviewRecord,
  type CaptureStatus,
  type FetchAttemptRecord,
  type FetchOutcome,
  getLatestContentCapture,
  getSourceById,
  InvalidSourceUrlError,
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
} from "./repository.ts";
export {
  type CachedRobotsEntry,
  DEFAULT_BOT_NAME,
  DEFAULT_ROBOTS_CACHE_TTL_MS,
  DEFAULT_USER_AGENT,
  evaluateRobots,
  isSoft404RobotsResponse,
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
