/** Sources, respectful downloading, captures and text-fingerprint versioning. */
export const moduleInfo = { name: "sources", layer: "core" } as const;

export {
  type ExtractCaptureWithConnectorOptions,
  type ExtractCaptureWithConnectorResult,
  extractCaptureWithConnector,
  fetchRegisteredSourceWithConnector,
  getSourceConnector,
  isRegisteredConnectorId,
  listSourceConnectors,
  requireSourceConnector,
  SOURCE_CONNECTORS,
  UnknownConnectorError,
} from "./connectors/registry.ts";
export type {
  ConnectorFetchOptions,
  OriginConnectorId,
  SourceConnector,
} from "./connectors/types.ts";
export {
  buildUamGuideUrl,
  buildUamListingUrl,
  type DiscoverUamGuidesInput,
  type DiscoverUamGuidesResult,
  discoverUamGuides,
  fetchUamGuide,
  parseUamGuideUrl,
  parseUamListingHtml,
  toSigmaAcademicYear,
  UAM_CONNECTOR_ID,
  UAM_DEFAULT_BASE_URL,
  UAM_LEGAL_NOTICE_URL,
  UAM_MIN_INTERVAL_SECONDS,
  UAM_NORMALIZER_VERSION,
  type UamDiscoveredGuide,
  type UamGuideRequestParams,
  uamConnector,
  uamExtractionProfile,
  uamHtmlNormalizer,
} from "./connectors/uam.ts";
export {
  buildUrjcGuideUrl,
  type DiscoverUrjcGuidesInput,
  type DiscoverUrjcGuidesResult,
  discoverUrjcGuides,
  type FetchUrjcGuideOptions,
  fetchUrjcGuide,
  parseUrjcGuideStatusesHtml,
  parseUrjcGuideUrl,
  parseUrjcSubjectsXml,
  URJC_CONNECTOR_ID,
  URJC_DEFAULT_BASE_URL,
  URJC_LEGAL_NOTICE_URL,
  URJC_MIN_INTERVAL_SECONDS,
  URJC_NORMALIZER_VERSION,
  type UrjcDiscoveredGuide,
  type UrjcGuideParams,
  type UrjcGuideStatusEntry,
  type UrjcSubjectEntry,
  urjcConnector,
  urjcExtractionProfile,
  urjcPdfNormalizer,
} from "./connectors/urjc.ts";

export {
  type CreditParseResult,
  parseExactCredits,
} from "./extraction/credits.ts";
export {
  createExtractionNormalizer,
  DEFAULT_CRITICAL_FIELDS,
  EXTRACTOR_ENGINE_VERSION,
  extractDocument,
} from "./extraction/extractor.ts";
export {
  decodeHtmlBytes,
  type ParsedHtmlResult,
  parseHtmlDocument,
  type SelectorMatch,
} from "./extraction/html-parser.ts";
export { parsePdfDocument } from "./extraction/pdf-parser.ts";
export {
  emptyPiiBreakdown,
  type SanitizedDocumentResult,
  type ScrubTextResult,
  sanitizeDocumentPii,
  scrubPiiText,
  sumPiiBreakdown,
} from "./extraction/pii.ts";
export { listPublicGuideOrigins } from "./extraction/public-origins.ts";
export {
  CaptureNotExtractableError,
  type ExtractCaptureInput,
  type ExtractCaptureResult,
  type ExtractionRecord,
  extractCapture,
  type FragmentRecord,
  getExtractionOrigin,
  getLatestExtractionForCapture,
  listExtractionsForCapture,
  listFragmentsForExtraction,
} from "./extraction/service.ts";
export type {
  ConnectorExtractionProfile,
  DocumentFormat,
  ExtractedCredits,
  ExtractedFieldName,
  ExtractedFields,
  ExtractedFragment,
  ExtractionInput,
  ExtractionOutput,
  FieldExtractionRule,
  FragmentField,
  FragmentLocator,
  KeyValuePair,
  PiiProfileRules,
  PiiRemovalBreakdown,
  PiiRemovalSummary,
  QualityIssue,
  QualityReport,
  StructuredDocument,
  StructuredPage,
  StructuredSection,
} from "./extraction/types.ts";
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
export {
  sourceExtractJob,
  sourceFetchJob,
  sourcePurgeOriginalsJob,
} from "./jobs.ts";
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
  CaptureReviewConflictError,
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
  getReviewDetail,
  getReviewOriginalStatus,
  listActiveSourceCounts,
  listCaptureCoverage,
  listReviewQueue,
  listSourceSummaries,
  readReviewOriginal,
} from "./review.ts";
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
