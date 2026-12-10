import { readFileSync, writeFileSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";
import type { FileStore } from "@ea/files";
import {
  listInstitutionsByIds,
  listPublicInstitutions,
} from "@ea/institutions";
import { drain, enqueue, getJobInfo } from "@ea/jobs";
import {
  buildUamGuideUrl,
  buildUamListingUrl,
  type ConnectorFetchOptions,
  discoverUamGuides,
  EXTRACTOR_ENGINE_VERSION,
  getCapturePurge,
  getLatestCaptureReview,
  getLatestExtractionForCapture,
  type HostRateLimiter,
  listCapturesForSource,
  listFetchAttemptsForSource,
  listFragmentsForExtraction,
  listReviewQueue,
  listSourceSummaries,
  parseUamGuideUrl,
  type RobotsCache,
  registerSource,
  sourceExtractJob,
  sourceFetchJob,
  toSigmaAcademicYear,
  UAM_CONNECTOR_ID,
  UAM_DEFAULT_BASE_URL,
  UAM_LEGAL_NOTICE_URL,
  UAM_MIN_INTERVAL_SECONDS,
  UAM_NORMALIZER_VERSION,
  type UamDiscoveredGuide,
  uamExtractionProfile,
} from "@ea/sources";
import type { UamPilotBatchCliOptions } from "./commands/uam-pilot-batch-args.ts";
import { createHandlers } from "./handlers.ts";
import type { Logger } from "./log.ts";

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "::1", "[::1]"]);
const CAPTURE_FILE_KEY_PATTERN = /^captures\/[0-9a-f]{64}$/;
const SHA256_HEX_PATTERN = /^[0-9a-f]{64}$/;
const DEFAULT_RECOVERY_BACKOFF_MS = 15_000;

export const EXPECTED_UAM_EXTRACTOR_VERSION = `${EXTRACTOR_ENGINE_VERSION}+${uamExtractionProfile.profileId}@${uamExtractionProfile.version}`;
const CRITICAL_FIELDS = uamExtractionProfile.criticalFields ?? [
  "code",
  "title",
  "credits",
  "contents",
];

export type BatchGuideStatus =
  | "ready_for_review"
  | "in_review"
  | "reviewed"
  | "extraction_invalid"
  | "absent";

export type PiiLeakFinding = {
  fragmentId: string;
  field: string;
  rule: string;
};

export type ValidatedDatabaseEnv = {
  mode: "pruebas_or_remote" | "local_test";
  host: string;
  port: string;
  database: string;
  sslmode: string;
};

export type ResolvedInstitution = {
  id: string;
  code: string;
  name: string;
  website: string;
};

export type ManifestGuideRef = {
  code: string;
  title: string;
  courseYear: string | null;
  credits: string | null;
  period: string | null;
  language: string | null;
  guideUrl: string;
  sourceId?: string | null;
  fetchJobId?: string | null;
  extractJobId?: string | null;
};

export type GuideInspection = {
  code: string;
  discoveredTitle: string;
  courseYear: string | null;
  discoveredCredits: string | null;
  discoveredPeriod: string | null;
  guideUrl: string;
  host: string;
  registered: boolean;
  sourceId: string | null;
  sourceStatus: {
    status: string;
    minIntervalSeconds: number;
    robotsStatus: string;
    robotsCheckedAt: string | null;
    tdmReservation: string;
    legalNoticeUrl: string | null;
  } | null;
  policy: {
    ok: boolean;
    issues: string[];
  };
  attemptCount: number;
  lastAttempt: {
    id: string;
    attemptedAt: string;
    outcome: string;
    httpStatus: number | null;
    attemptNumber: number;
    errorCode: string | null;
    durationMs: number;
    captureId: string | null;
    host: string;
  } | null;
  captureCount: number;
  latestCapture: {
    id: string;
    status: string;
    capturedAt: string;
    httpStatus: number | null;
  } | null;
  capture: {
    captureId: string;
    status: string;
    capturedAt: string;
    httpStatus: number | null;
    contentType: string | null;
    fileSizeBytes: number | null;
    fileKey: string | null;
    fileSha256: string | null;
    normalizedTextSha256: string | null;
    normalizerVersion: string | null;
    originalPurged: boolean;
  } | null;
  extraction: {
    extractionId: string;
    extractorVersion: string;
    profileId: string;
    extractedAt: string;
    code: string | null;
    title: string | null;
    credits: { value: string; system: string; raw: string } | null;
    period: string | null;
    languages: string[];
    contentsLength: number;
    learningOutcomesLength: number;
    piiRemovedCount: number;
    piiBreakdown: Record<string, number>;
    qualityReport: {
      missingFields: string[];
      doubtfulFields: { field: string; reason: string }[];
      needsReview: boolean;
      reasons: string[];
      privateCourseCatalogue?: true;
    };
  } | null;
  evidence: {
    fragmentCount: number;
    fragmentsByField: Record<string, number>;
    criticalFieldsCovered: boolean;
    piiLeakCount: number;
    piiLeaks: PiiLeakFinding[];
  } | null;
  review: {
    latestDecision: "pending" | "in_review" | "published" | "rejected";
    inReviewQueue: boolean;
    decidedAt: string | null;
    reviewUrlPath: string;
  } | null;
  jobs?: {
    fetchJob: {
      jobId: string;
      status: string;
      retryCount: number | null;
      completedOn: string | null;
    } | null;
    extractJob: {
      jobId: string;
      status: string;
      retryCount: number | null;
      completedOn: string | null;
    } | null;
  };
  checks: {
    policyOk: boolean;
    captureOk: boolean;
    extractionIntegrityOk: boolean;
    extractionCriticalOk: boolean;
    piiCleanOk: boolean;
    reviewQueueOk: boolean;
  };
  batchStatus: BatchGuideStatus;
  blockingReasons: string[];
};

export type PlannedGuideAction =
  | "enqueue_fetch"
  | "enqueue_extract"
  | "already_captured_and_extracted"
  | "already_reviewed"
  | "already_attempted"
  | "blocked_by_policy";

export type EnqueueGuideOutcome = {
  code: string;
  title: string;
  guideUrl: string;
  sourceId: string | null;
  preexisting: boolean;
  action: PlannedGuideAction;
  outcome:
    | "enqueued"
    | "duplicate"
    | "deferred_by_limit"
    | "extract_enqueued"
    | "extract_duplicate"
    | "already_captured_and_extracted"
    | "already_reviewed"
    | "already_attempted"
    | "blocked_by_policy";
  retried: boolean;
  refreshed: boolean;
  retryEligible: boolean;
  captureId: string | null;
  extractionId: string | null;
  fetchJobId: string | null;
  extractJobId: string | null;
  policyIssues: string[];
  lastAttemptOutcome: string | null;
  lastErrorCode: string | null;
};

export type SourceSyncTarget = {
  connector: typeof UAM_CONNECTOR_ID;
  academicYear: string;
  centreCode: string;
  planCode: string;
  institutionId?: string;
  expectedCount?: number;
  maxNewFetchesPerRun: number;
  retryFailed: boolean;
  retryUnavailable: boolean;
};

const SOURCE_SYNC_ALLOWED_KEYS = new Set([
  "connector",
  "academicYear",
  "centreCode",
  "planCode",
  "institutionId",
  "expectedCount",
  "maxNewFetchesPerRun",
  "retryFailed",
  "retryUnavailable",
]);
const SYNC_YEAR_RANGE_RE = /^(\d{4})-(\d{2})$/;
const SYNC_YEAR_SINGLE_RE = /^(\d{4})$/;
const SYNC_CODE_RE = /^\d{1,10}$/;
const SYNC_UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * Strictly parses the `SOURCE_SYNC_TARGETS` environment configuration into
 * bounded public academic targets. Rejects arbitrary URLs, hosts, unknown keys,
 * or unsupported connectors (I1-09, FU-02).
 */
export function parseSourceSyncTargets(
  raw: string | undefined,
): SourceSyncTarget[] {
  if (!raw || raw.trim().length === 0) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    fail("SOURCE_SYNC_TARGETS must be valid JSON");
  }
  if (!Array.isArray(parsed)) {
    fail("SOURCE_SYNC_TARGETS must be a JSON array");
  }
  if (parsed.length > 10) {
    fail("SOURCE_SYNC_TARGETS supports at most 10 entries");
  }

  const targets: SourceSyncTarget[] = [];
  for (const item of parsed) {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      fail("Each SOURCE_SYNC_TARGETS entry must be a JSON object");
    }
    const obj = item as Record<string, unknown>;
    for (const key of Object.keys(obj)) {
      if (!SOURCE_SYNC_ALLOWED_KEYS.has(key)) {
        fail(`Unsupported key "${key}" in SOURCE_SYNC_TARGETS`);
      }
    }
    if (obj.connector !== UAM_CONNECTOR_ID) {
      fail(
        `Unsupported connector in SOURCE_SYNC_TARGETS (expected ${UAM_CONNECTOR_ID})`,
      );
    }

    const academicYear =
      typeof obj.academicYear === "string" ? obj.academicYear.trim() : "";
    const range = SYNC_YEAR_RANGE_RE.exec(academicYear);
    const single = SYNC_YEAR_SINGLE_RE.exec(academicYear);
    if (range?.[1] && range[2]) {
      const start = Number.parseInt(range[1], 10);
      const end = Number.parseInt(range[2], 10);
      if (start < 2000 || start > 2100 || (start + 1) % 100 !== end) {
        fail("Invalid academicYear in SOURCE_SYNC_TARGETS");
      }
    } else if (single?.[1]) {
      const start = Number.parseInt(single[1], 10);
      if (start < 2000 || start > 2100) {
        fail("Invalid academicYear in SOURCE_SYNC_TARGETS");
      }
    } else {
      fail("Invalid academicYear in SOURCE_SYNC_TARGETS");
    }

    const centreCode =
      typeof obj.centreCode === "string" ? obj.centreCode.trim() : "";
    const planCode =
      typeof obj.planCode === "string" ? obj.planCode.trim() : "";
    if (!SYNC_CODE_RE.test(centreCode) || !SYNC_CODE_RE.test(planCode)) {
      fail("centreCode and planCode must be numeric SIGMA codes");
    }

    let institutionId: string | undefined;
    if (obj.institutionId !== undefined) {
      if (
        typeof obj.institutionId !== "string" ||
        !SYNC_UUID_RE.test(obj.institutionId.trim())
      ) {
        fail("institutionId in SOURCE_SYNC_TARGETS must be a valid UUID");
      }
      institutionId = obj.institutionId.trim().toLowerCase();
    }

    let expectedCount: number | undefined;
    if (obj.expectedCount !== undefined) {
      if (
        typeof obj.expectedCount !== "number" ||
        !Number.isInteger(obj.expectedCount) ||
        obj.expectedCount < 1 ||
        obj.expectedCount > 500
      ) {
        fail("expectedCount in SOURCE_SYNC_TARGETS must be an integer 1..500");
      }
      expectedCount = obj.expectedCount;
    }

    const maxNewFetchesPerRun =
      obj.maxNewFetchesPerRun === undefined ? 40 : obj.maxNewFetchesPerRun;
    if (
      typeof maxNewFetchesPerRun !== "number" ||
      !Number.isInteger(maxNewFetchesPerRun) ||
      maxNewFetchesPerRun < 1 ||
      maxNewFetchesPerRun > 100
    ) {
      fail(
        "maxNewFetchesPerRun in SOURCE_SYNC_TARGETS must be an integer 1..100",
      );
    }

    const retryFailed =
      obj.retryFailed === undefined ? true : Boolean(obj.retryFailed);
    const retryUnavailable =
      obj.retryUnavailable === undefined
        ? false
        : Boolean(obj.retryUnavailable);
    if (retryUnavailable && !retryFailed) {
      fail("retryUnavailable requires retryFailed in SOURCE_SYNC_TARGETS");
    }

    targets.push({
      connector: UAM_CONNECTOR_ID,
      academicYear,
      centreCode,
      planCode,
      institutionId,
      expectedCount,
      maxNewFetchesPerRun,
      retryFailed,
      retryUnavailable,
    });
  }
  return targets;
}

export type HostCadenceEntry = {
  policyMinIntervalSeconds: number;
  attemptCount: number;
  minTransitionDeltaMs: number | null;
  crossGuideTransitions: number;
  transitions: {
    fromCode: string;
    toCode: string;
    crossGuide: boolean;
    attemptedAtDeltaMs: number;
  }[];
  note: string;
};

export type BatchVerificationManifest = {
  schemaVersion: 1;
  command: "preflight" | "verify" | "run";
  generatedAt: string;
  environment: ValidatedDatabaseEnv & { nodeVersion: string };
  scope: {
    policyId: "FU-02";
    connector: typeof UAM_CONNECTOR_ID;
    extractorVersion: string;
    normalizerVersion: typeof UAM_NORMALIZER_VERSION;
    minIntervalSeconds: typeof UAM_MIN_INTERVAL_SECONDS;
    legalNoticeUrl: typeof UAM_LEGAL_NOTICE_URL;
    institution: ResolvedInstitution;
    academicYear: string;
    sigmaAcademicYear: string;
    centreCode: string;
    planCode: string;
    listingUrl: string;
    discoverySource: "live" | "manifest";
    droppedTeacherCells: number | null;
  };
  counts: {
    discovered: number;
    expectedCount: number | null;
    expectedCountMatches: boolean | null;
    registered: number;
    captured: number;
    extracted: number;
    readyForReview: number;
    inReview: number;
    reviewed: number;
    extractionInvalid: number;
    absent: number;
    inReviewQueue: number;
  };
  duplicates: {
    duplicateDiscoveredCodes: string[];
    duplicateGuideUrls: string[];
    duplicateSourceIds: string[];
    duplicateExtractedCodes: string[];
    mismatchedExtractedCodes: string[];
    hasDuplicates: boolean;
  };
  qualitySummary: {
    cleanQualityCount: number;
    needsReviewCount: number;
    missingFieldCounts: Record<string, number>;
    doubtfulFieldCounts: Record<string, number>;
    fragmentCountRange: { min: number; max: number } | null;
    piiRemovedRange: { min: number; max: number } | null;
    totalPiiRemoved: number;
    totalPiiLeaks: number;
  };
  hostCadenceAudit: Record<string, HostCadenceEntry>;
  reviewQueueUrlPath: "/equipo/revision";
  allCleanReady: boolean;
  allPendingInReviewQueue: boolean;
  guides: GuideInspection[];
  humanReviewReminder: string;
};

export type BatchEnqueueManifest = {
  schemaVersion: 1;
  command: "enqueue";
  generatedAt: string;
  environment: ValidatedDatabaseEnv & { nodeVersion: string };
  scope: {
    policyId: "FU-02";
    connector: typeof UAM_CONNECTOR_ID;
    extractorVersion: string;
    normalizerVersion: typeof UAM_NORMALIZER_VERSION;
    minIntervalSeconds: typeof UAM_MIN_INTERVAL_SECONDS;
    legalNoticeUrl: typeof UAM_LEGAL_NOTICE_URL;
    institution: ResolvedInstitution;
    academicYear: string;
    sigmaAcademicYear: string;
    centreCode: string;
    planCode: string;
    listingUrl: string;
    droppedTeacherCells: number;
  };
  options: {
    retryFailed: boolean;
    retryUnavailable: boolean;
    refresh: boolean;
    expectedCount: number | null;
  };
  counts: {
    discovered: number;
    enqueuedFetch: number;
    duplicateFetch: number;
    deferredByLimit: number;
    enqueuedExtract: number;
    duplicateExtract: number;
    alreadyCapturedAndExtracted: number;
    alreadyReviewed: number;
    alreadyAttempted: number;
    blockedByPolicy: number;
  };
  cooldownWaitedMs: {
    beforeDiscovery: number;
    afterDiscovery: number;
  };
  guides: (ManifestGuideRef & EnqueueGuideOutcome)[];
};

export type BatchRunResult = {
  schemaVersion: 1;
  command: "run";
  generatedAt: string;
  enqueue: Omit<BatchEnqueueManifest, "schemaVersion" | "command">;
  drainPasses: {
    pass: number;
    reason: "initial" | "transient_recovery";
    retriedCodes: string[];
    completed: number;
    failed: number;
  }[];
  verification: BatchVerificationManifest;
};

export type UamBatchDependencies = {
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  fetchFn?: typeof fetch;
  rateLimiter?: HostRateLimiter;
  robotsCache?: RobotsCache;
  files?: FileStore;
  recoveryBackoffMs?: number;
  fetchMaxAttempts?: number;
  fetchBaseBackoffMs?: number;
  fetchRequestTimeoutMs?: number;
  allowPrivateAddresses?: boolean;
};

export class UamBatchError extends Error {
  override name = "UamBatchError";
}

const PII_LEAK_CHECKS: readonly { name: string; pattern: RegExp }[] = [
  {
    name: "email",
    pattern:
      /(?<![a-z0-9._%+-])(?:mailto:)?[a-z0-9._%+-]{1,64}(?:@|[ \t]{0,3}(?:\[(?:at|arroba)\]|\((?:at|arroba)\))[ \t]{0,3})[a-z0-9.-]{1,253}(?:\.|[ \t]{0,3}(?:\[dot\]|\(dot\))[ \t]{0,3})[a-z]{2,63}(?![a-z0-9-])/i,
  },
  { name: "uam_paginas_blancas", pattern: /paginas-blancas/i },
  {
    name: "labeled_phone",
    pattern:
      /\b(?:tel(?:[eé]fono)?|tfno|tlf|phone|mobile|m[oó]vil|fax|ext)\.?[ \t]*[:#]?[ \t]*(?:\(\+?\d{1,3}\)|\+?\d)[\d \t().-]{5,23}\d(?!\d)/i,
  },
  {
    name: "international_phone",
    pattern:
      /(?<![\w/])(?:\+|00[ \t]{0,3})[1-9]\d{0,2}(?:[ \t().-]{0,4}\d){7,13}(?!\w)/,
  },
  {
    name: "uam_section_1_11",
    pattern:
      /(?:^|\n)\s*1\.11(?:\.\d+)?\.?\s*coordinador|\bcoordinador(?:\/a|a)?\s+de\s+la\s+asignatura\b/i,
  },
  {
    name: "uam_english_tab_disclaimer",
    pattern: /non-sworn\s+machine\s+translation/i,
  },
];

function fail(message: string): never {
  throw new UamBatchError(message);
}

function normalizeHost(rawUrl: string): string {
  return new URL(rawUrl).host.toLowerCase();
}

function normalizeRegistrableDomain(rawUrl: string): string {
  return new URL(rawUrl).hostname.replace(/^www\./i, "").toLowerCase();
}

function defaultSleep(ms: number): Promise<void> {
  return delay(ms);
}

/**
 * Validates DATABASE_URL strictly for least-privilege runtime access (`ea_app`)
 * and mandatory TLS (`sslmode=verify-full`) on non-loopback hosts (AR-14).
 */
export function validateBatchDatabaseUrl(
  rawUrl: string | undefined,
  allowLocalTest: boolean,
): ValidatedDatabaseEnv {
  if (!rawUrl) {
    fail("DATABASE_URL is required");
  }
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    fail("DATABASE_URL is not a valid URL");
  }
  if (parsed.protocol !== "postgresql:" && parsed.protocol !== "postgres:") {
    fail("DATABASE_URL must use postgresql:// or postgres://");
  }
  if (parsed.username !== "ea_app") {
    fail("DATABASE_URL must connect exclusively with the ea_app role");
  }
  if (!parsed.password) {
    fail("DATABASE_URL must include the ea_app password");
  }

  const host = parsed.hostname.toLowerCase();
  const database = parsed.pathname.replace(/^\/+/, "");
  const sslmode = parsed.searchParams.get("sslmode") ?? "none";
  if (!database) {
    fail("DATABASE_URL must specify a database name");
  }

  const isLoopback = LOOPBACK_HOSTS.has(host);
  if (allowLocalTest) {
    if (!isLoopback) {
      fail("--allow-local-test is only permitted against a loopback database");
    }
    return {
      mode: "local_test",
      host,
      port: parsed.port || "5432",
      database,
      sslmode,
    };
  }

  if (!isLoopback && sslmode !== "verify-full") {
    fail("Remote PostgreSQL connections require sslmode=verify-full (AR-14)");
  }

  return {
    mode: isLoopback ? "local_test" : "pruebas_or_remote",
    host,
    port: parsed.port || "5432",
    database,
    sslmode,
  };
}

/**
 * Resolves the existing UAM institution strictly from `institutions.institution`.
 * Never creates or mutates catalog or institutional records.
 */
export async function resolveUamInstitution(
  explicitId?: string,
): Promise<ResolvedInstitution> {
  const expectedDomain = normalizeRegistrableDomain(UAM_LEGAL_NOTICE_URL);
  if (explicitId) {
    const [found] = await listInstitutionsByIds([explicitId]);
    if (!found) {
      fail("Specified institutionId does not exist in this environment");
    }
    if (
      !found.website ||
      normalizeRegistrableDomain(found.website) !== expectedDomain
    ) {
      fail(`Specified institution website does not match ${expectedDomain}`);
    }
    return {
      id: found.id,
      code: found.code,
      name: found.name,
      website: found.website,
    };
  }

  const publicInstitutions = await listPublicInstitutions();
  const all = await listInstitutionsByIds(
    publicInstitutions.map((inst) => inst.id),
  );
  const matches = all.filter((inst) => {
    if (!inst.website) return false;
    try {
      return normalizeRegistrableDomain(inst.website) === expectedDomain;
    } catch {
      return false;
    }
  });
  if (matches.length === 0) {
    fail(
      `No institution matching ${expectedDomain} exists in this environment`,
    );
  }
  if (matches.length > 1) {
    fail(
      `Multiple institutions match ${expectedDomain}; pass --institution-id explicitly`,
    );
  }
  const inst = matches[0] as (typeof matches)[number];
  return {
    id: inst.id,
    code: inst.code,
    name: inst.name,
    website: inst.website ?? "",
  };
}

export function detectGuidePiiLeaks(
  fragments: readonly { id: string; field: string; text: string }[],
): PiiLeakFinding[] {
  const findings: PiiLeakFinding[] = [];
  for (const frag of fragments) {
    for (const check of PII_LEAK_CHECKS) {
      if (check.pattern.test(frag.text)) {
        findings.push({
          fragmentId: frag.id,
          field: frag.field,
          rule: check.name,
        });
      }
    }
  }
  return findings;
}

export function checkUamSourcePolicy(
  sourceRow: {
    institutionId: string;
    kind: string;
    connector: string;
    status: string;
    tdmReservation: string;
    robotsStatus: string;
    minIntervalSeconds: number;
    legalNoticeUrl: string | null;
  } | null,
  institutionId: string,
): { ok: boolean; issues: string[] } {
  const issues: string[] = [];
  if (!sourceRow) {
    return { ok: false, issues: ["source_missing"] };
  }
  if (sourceRow.institutionId !== institutionId) {
    issues.push("institution_mismatch");
  }
  if (sourceRow.kind !== "html") {
    issues.push("kind_mismatch");
  }
  if (sourceRow.connector !== UAM_CONNECTOR_ID) {
    issues.push("connector_mismatch");
  }
  if (sourceRow.status !== "active") {
    issues.push(`status_${sourceRow.status}`);
  }
  if (sourceRow.tdmReservation === "reserved") {
    issues.push("tdm_reserved");
  }
  if (sourceRow.robotsStatus === "disallowed") {
    issues.push("robots_disallowed");
  }
  if (sourceRow.minIntervalSeconds < UAM_MIN_INTERVAL_SECONDS) {
    issues.push(
      `min_interval_below_floor_${sourceRow.minIntervalSeconds}_lt_${UAM_MIN_INTERVAL_SECONDS}`,
    );
  }
  if (sourceRow.legalNoticeUrl !== UAM_LEGAL_NOTICE_URL) {
    issues.push("legal_notice_url_mismatch");
  }
  return { ok: issues.length === 0, issues };
}

export function computeHostCooldownRemainingMs(
  summaries: readonly {
    source: { url: string; minIntervalSeconds: number };
    lastAttempt: { attemptedAt: Date | null } | null;
  }[],
  targetHost: string,
  minIntervalSeconds: number,
  nowMs: number,
  extraLastRequestAtMs?: number | null,
): number {
  const normalizedHost = targetHost.toLowerCase();
  let effectiveMinSeconds = Math.max(
    UAM_MIN_INTERVAL_SECONDS,
    minIntervalSeconds,
  );
  let latestMs: number | null =
    extraLastRequestAtMs !== undefined && extraLastRequestAtMs !== null
      ? extraLastRequestAtMs
      : null;

  for (const row of summaries) {
    let rowHost: string;
    try {
      rowHost = normalizeHost(row.source.url);
    } catch {
      continue;
    }
    if (rowHost !== normalizedHost) continue;
    effectiveMinSeconds = Math.max(
      effectiveMinSeconds,
      row.source.minIntervalSeconds,
    );
    const attemptedAt = row.lastAttempt?.attemptedAt;
    if (attemptedAt) {
      const ts = new Date(attemptedAt).getTime();
      if (Number.isFinite(ts) && (latestMs === null || ts > latestMs)) {
        latestMs = ts;
      }
    }
  }

  if (latestMs === null) return 0;
  return Math.max(0, latestMs + effectiveMinSeconds * 1000 - nowMs);
}

/**
 * Validates every discovered UAM guide against FU-02 canonical Spanish-tab and
 * bounded academic scope invariants (never allows English tab or foreign plan).
 */
export function validateDiscoveredUamGuides(
  guides: readonly UamDiscoveredGuide[],
  scope: {
    academicYear: string;
    centreCode: string;
    planCode: string;
    baseUrl?: string;
  },
): ManifestGuideRef[] {
  const expectedSigmaYear = toSigmaAcademicYear(scope.academicYear);
  const seenCodes = new Set<string>();
  const seenUrls = new Set<string>();
  const validated: ManifestGuideRef[] = [];

  for (const guide of guides) {
    const code = guide.code.trim();
    if (!code) {
      fail("Discovered UAM guide has empty course code");
    }
    if (seenCodes.has(code)) {
      fail(`Duplicate discovered UAM course code: ${code}`);
    }
    const parsed = parseUamGuideUrl(guide.guideUrl);
    if (!parsed) {
      fail(`Discovered UAM guide ${code} has an invalid guideUrl`);
    }
    const canonical = buildUamGuideUrl({
      ...(scope.baseUrl ? { baseUrl: scope.baseUrl } : {}),
      formFields: parsed.formFields,
    });
    if (canonical !== guide.guideUrl) {
      fail(`Discovered UAM guide ${code} URL is not in canonical FU-02 form`);
    }
    if (parsed.formFields.idiomaPais !== "es.ES") {
      fail(`Discovered UAM guide ${code} is not in official Spanish (es.ES)`);
    }
    if (parsed.formFields.entradaPublica !== "true") {
      fail(`Discovered UAM guide ${code} does not use entradaPublica=true`);
    }
    if (parsed.formFields._anoAcademico !== expectedSigmaYear) {
      fail(
        `Discovered UAM guide ${code} academic year (${String(parsed.formFields._anoAcademico)}) does not match ${expectedSigmaYear}`,
      );
    }
    if (parsed.formFields._centroDesc !== scope.centreCode) {
      fail(
        `Discovered UAM guide ${code} centre (${String(parsed.formFields._centroDesc)}) does not match ${scope.centreCode}`,
      );
    }
    if (parsed.formFields._codigoPlan !== scope.planCode) {
      fail(
        `Discovered UAM guide ${code} plan (${String(parsed.formFields._codigoPlan)}) does not match ${scope.planCode}`,
      );
    }
    if (parsed.formFields._codAsignatura !== code) {
      fail(
        `Discovered UAM guide ${code} URL _codAsignatura (${String(parsed.formFields._codAsignatura)}) does not match discovered code`,
      );
    }
    if (seenUrls.has(guide.guideUrl)) {
      fail(`Duplicate discovered canonical URL for course code ${code}`);
    }
    seenCodes.add(code);
    seenUrls.add(guide.guideUrl);
    validated.push({
      code,
      title: guide.title.trim(),
      courseYear: guide.courseYear,
      credits: guide.credits,
      period: guide.period,
      language: guide.language,
      guideUrl: guide.guideUrl,
    });
  }

  validated.sort((a, b) => a.code.localeCompare(b.code, "en"));
  return validated;
}

export function planGuideAction(
  state: GuideInspection,
  options: {
    retryFailed: boolean;
    retryUnavailable: boolean;
    refresh: boolean;
  },
): { action: PlannedGuideAction; retryEligible: boolean } {
  if (state.registered && !state.policy.ok) {
    return { action: "blocked_by_policy", retryEligible: false };
  }

  if (state.capture) {
    const decision = state.review?.latestDecision ?? "pending";
    if (decision === "published" || decision === "rejected") {
      return {
        action: options.refresh ? "enqueue_fetch" : "already_reviewed",
        retryEligible: false,
      };
    }

    const hasCurrentExtraction =
      state.extraction !== null &&
      state.extraction.extractorVersion === EXPECTED_UAM_EXTRACTOR_VERSION &&
      state.extraction.profileId === UAM_CONNECTOR_ID;

    if (state.checks.captureOk && hasCurrentExtraction) {
      return {
        action: options.refresh
          ? "enqueue_fetch"
          : "already_captured_and_extracted",
        retryEligible: false,
      };
    }

    // Downloaded capture without current-version extraction: enqueue ONLY
    // sources.extract (zero HTTP traffic to UAM).
    if (state.checks.captureOk) {
      return { action: "enqueue_extract", retryEligible: false };
    }
  }

  const hadPriorAttempt = state.attemptCount > 0 || state.captureCount > 0;
  if (hadPriorAttempt) {
    const lastOutcome =
      state.lastAttempt?.outcome ?? state.latestCapture?.status ?? null;
    if (lastOutcome === "reserved" || lastOutcome === "robots_disallowed") {
      return { action: "blocked_by_policy", retryEligible: false };
    }
    const retryableFailure =
      lastOutcome === "failed" || lastOutcome === "retryable_error";
    const isUnavailable = lastOutcome === "unavailable";
    const retryEligible = retryableFailure || isUnavailable;
    if (options.refresh) {
      return { action: "enqueue_fetch", retryEligible };
    }
    if (
      (options.retryFailed && retryableFailure) ||
      (options.retryFailed && options.retryUnavailable && isUnavailable)
    ) {
      return { action: "enqueue_fetch", retryEligible };
    }
    return { action: "already_attempted", retryEligible };
  }

  return { action: "enqueue_fetch", retryEligible: false };
}

type SourceSummaryRow = Awaited<ReturnType<typeof listSourceSummaries>>[number];
type FetchAttemptRow = Awaited<
  ReturnType<typeof listFetchAttemptsForSource>
>[number];

async function inspectOneGuide(
  guide: ManifestGuideRef,
  institutionId: string,
  summaryByUrl: Map<string, SourceSummaryRow>,
  reviewQueueIds: Set<string>,
  attemptsOut: Map<string, { code: string; attempts: FetchAttemptRow[] }>,
): Promise<GuideInspection> {
  const host = normalizeHost(guide.guideUrl);
  const summary = summaryByUrl.get(guide.guideUrl) ?? null;
  const sourceRow = summary?.source ?? null;

  if (!sourceRow) {
    return {
      code: guide.code,
      discoveredTitle: guide.title,
      courseYear: guide.courseYear,
      discoveredCredits: guide.credits,
      discoveredPeriod: guide.period,
      guideUrl: guide.guideUrl,
      host,
      registered: false,
      sourceId: null,
      sourceStatus: null,
      policy: { ok: false, issues: ["source_missing"] },
      attemptCount: 0,
      lastAttempt: null,
      captureCount: 0,
      latestCapture: null,
      capture: null,
      extraction: null,
      evidence: null,
      review: null,
      checks: {
        policyOk: false,
        captureOk: false,
        extractionIntegrityOk: false,
        extractionCriticalOk: false,
        piiCleanOk: false,
        reviewQueueOk: false,
      },
      batchStatus: "absent",
      blockingReasons: ["source_not_registered"],
    };
  }

  const policy = checkUamSourcePolicy(sourceRow, institutionId);
  const [attempts, captures] = await Promise.all([
    listFetchAttemptsForSource(sourceRow.id),
    listCapturesForSource(sourceRow.id),
  ]);
  attemptsOut.set(sourceRow.id, { code: guide.code, attempts });

  const latestAttempt = attempts[0] ?? null;
  const latestCapture = captures[0] ?? null;
  const latestDownloaded =
    captures.find((cap) => cap.status === "downloaded") ?? null;

  let extractionRow: Awaited<
    ReturnType<typeof getLatestExtractionForCapture>
  > | null = null;
  let fragments: Awaited<ReturnType<typeof listFragmentsForExtraction>> = [];
  let latestReview: Awaited<ReturnType<typeof getLatestCaptureReview>> | null =
    null;
  let purgeRow: Awaited<ReturnType<typeof getCapturePurge>> | null = null;

  if (latestDownloaded) {
    [extractionRow, latestReview, purgeRow] = await Promise.all([
      getLatestExtractionForCapture(latestDownloaded.id),
      getLatestCaptureReview(latestDownloaded.id),
      getCapturePurge(latestDownloaded.id),
    ]);
    if (extractionRow) {
      fragments = await listFragmentsForExtraction(extractionRow.id);
    }
  }

  const blockingReasons: string[] = [];
  if (!policy.ok) {
    blockingReasons.push(...policy.issues.map((i) => `policy:${i}`));
  }

  let captureOk = false;
  if (!latestDownloaded) {
    if (latestCapture) {
      blockingReasons.push(`capture_status:${latestCapture.status}`);
    } else if (latestAttempt) {
      blockingReasons.push(
        `last_attempt:${latestAttempt.outcome}${latestAttempt.errorCode ? `(${latestAttempt.errorCode})` : ""}`,
      );
    } else {
      blockingReasons.push("capture_missing");
    }
  } else {
    const capIssues: string[] = [];
    if (
      latestDownloaded.httpStatus === null ||
      latestDownloaded.httpStatus < 200 ||
      latestDownloaded.httpStatus >= 300
    ) {
      capIssues.push(`http_status:${String(latestDownloaded.httpStatus)}`);
    }
    if (
      !latestDownloaded.fileKey ||
      !CAPTURE_FILE_KEY_PATTERN.test(latestDownloaded.fileKey)
    ) {
      capIssues.push("file_key_invalid");
    }
    if (
      latestDownloaded.fileSizeBytes === null ||
      latestDownloaded.fileSizeBytes <= 0
    ) {
      capIssues.push("file_size_empty");
    }
    if (
      !latestDownloaded.fileSha256 ||
      !SHA256_HEX_PATTERN.test(latestDownloaded.fileSha256)
    ) {
      capIssues.push("file_sha256_invalid");
    }
    if (
      !latestDownloaded.normalizedTextSha256 ||
      !SHA256_HEX_PATTERN.test(latestDownloaded.normalizedTextSha256)
    ) {
      capIssues.push("normalized_text_hash_invalid");
    }
    if (latestDownloaded.normalizerVersion !== UAM_NORMALIZER_VERSION) {
      capIssues.push(
        `normalizer_version_mismatch:${String(latestDownloaded.normalizerVersion)}`,
      );
    }
    if (purgeRow) {
      capIssues.push(`original_purged:${purgeRow.reason}`);
    }
    captureOk = capIssues.length === 0;
    if (!captureOk) {
      blockingReasons.push(...capIssues.map((i) => `capture:${i}`));
    }
  }

  const fragmentsByField: Record<string, number> = {};
  for (const frag of fragments) {
    fragmentsByField[frag.field] = (fragmentsByField[frag.field] ?? 0) + 1;
  }
  const piiLeaks = detectGuidePiiLeaks(fragments);
  const piiCleanOk = extractionRow ? piiLeaks.length === 0 : false;
  const criticalFieldsCovered = CRITICAL_FIELDS.every(
    (field) => (fragmentsByField[field] ?? 0) > 0,
  );

  let extractionIntegrityOk = false;
  let extractionCriticalOk = false;

  if (!extractionRow) {
    if (latestDownloaded) blockingReasons.push("extraction_missing");
  } else {
    const integrityIssues: string[] = [];
    const qualityIssues: string[] = [];

    if (extractionRow.extractorVersion !== EXPECTED_UAM_EXTRACTOR_VERSION) {
      integrityIssues.push(
        `extractor_version_mismatch:${extractionRow.extractorVersion}`,
      );
    }
    if (extractionRow.profileId !== UAM_CONNECTOR_ID) {
      integrityIssues.push(`profile_mismatch:${extractionRow.profileId}`);
    }
    if (extractionRow.qualityReport.privateCourseCatalogue) {
      integrityIssues.push("private_course_catalogue_blocked");
    }
    const fields = extractionRow.extractedFields;
    if (fields.code?.trim() !== guide.code) {
      integrityIssues.push(
        `extracted_code_mismatch:${String(fields.code)}!=expected_${guide.code}`,
      );
    }
    if (!fields.title?.trim()) {
      integrityIssues.push("title_missing");
    }
    if (!fields.credits?.value?.trim() || !fields.credits?.system?.trim()) {
      integrityIssues.push("credits_missing");
    }
    if (fragments.length === 0) {
      integrityIssues.push("fragments_empty");
    }
    if (!piiCleanOk) {
      integrityIssues.push(
        `pii_leak_detected:${piiLeaks.map((l) => `${l.field}:${l.rule}`).join(",")}`,
      );
    }

    if (!fields.contents?.trim()) {
      qualityIssues.push("contents_missing");
    }
    for (const criticalField of CRITICAL_FIELDS) {
      if ((fragmentsByField[criticalField] ?? 0) === 0) {
        qualityIssues.push(`missing_citation_fragment:${criticalField}`);
      }
    }
    if (extractionRow.qualityReport.missingFields.length > 0) {
      qualityIssues.push(
        `missing_fields:${extractionRow.qualityReport.missingFields.join(",")}`,
      );
    }
    if (extractionRow.qualityReport.needsReview) {
      qualityIssues.push(
        `quality_needs_review:${extractionRow.qualityReport.reasons.join(",")}`,
      );
    }

    extractionIntegrityOk = integrityIssues.length === 0;
    extractionCriticalOk = extractionIntegrityOk && qualityIssues.length === 0;
    blockingReasons.push(
      ...integrityIssues.map((i) => `extraction:${i}`),
      ...qualityIssues.map((i) => `quality:${i}`),
    );
  }

  const latestDecision = (latestReview?.decision ?? "pending") as
    | "pending"
    | "in_review"
    | "published"
    | "rejected";
  const inReviewQueue = latestDownloaded
    ? reviewQueueIds.has(latestDownloaded.id)
    : false;

  if (latestDownloaded) {
    if (latestDecision === "published" || latestDecision === "rejected") {
      blockingReasons.push(`already_reviewed:${latestDecision}`);
    } else if (!inReviewQueue) {
      blockingReasons.push("not_in_review_queue");
    }
  }

  const reviewQueueOk =
    Boolean(latestDownloaded) &&
    latestDecision !== "published" &&
    latestDecision !== "rejected" &&
    inReviewQueue;

  let batchStatus: BatchGuideStatus;
  if (!latestDownloaded) {
    batchStatus = "absent";
  } else if (latestDecision === "published" || latestDecision === "rejected") {
    batchStatus = "reviewed";
  } else if (
    !policy.ok ||
    !captureOk ||
    !extractionIntegrityOk ||
    !piiCleanOk ||
    !inReviewQueue
  ) {
    batchStatus = "extraction_invalid";
  } else if (extractionCriticalOk && latestDecision === "pending") {
    batchStatus = "ready_for_review";
  } else {
    batchStatus = "in_review";
  }

  return {
    code: guide.code,
    discoveredTitle: guide.title,
    courseYear: guide.courseYear,
    discoveredCredits: guide.credits,
    discoveredPeriod: guide.period,
    guideUrl: guide.guideUrl,
    host,
    registered: true,
    sourceId: sourceRow.id,
    sourceStatus: {
      status: sourceRow.status,
      minIntervalSeconds: sourceRow.minIntervalSeconds,
      robotsStatus: sourceRow.robotsStatus,
      robotsCheckedAt: sourceRow.robotsCheckedAt
        ? new Date(sourceRow.robotsCheckedAt).toISOString()
        : null,
      tdmReservation: sourceRow.tdmReservation,
      legalNoticeUrl: sourceRow.legalNoticeUrl,
    },
    policy,
    attemptCount: attempts.length,
    lastAttempt: latestAttempt
      ? {
          id: latestAttempt.id,
          attemptedAt: new Date(latestAttempt.attemptedAt).toISOString(),
          outcome: latestAttempt.outcome,
          httpStatus: latestAttempt.httpStatus,
          attemptNumber: latestAttempt.attemptNumber,
          errorCode: latestAttempt.errorCode,
          durationMs: latestAttempt.durationMs,
          captureId: latestAttempt.captureId,
          host: latestAttempt.host,
        }
      : null,
    captureCount: captures.length,
    latestCapture: latestCapture
      ? {
          id: latestCapture.id,
          status: latestCapture.status,
          capturedAt: new Date(latestCapture.capturedAt).toISOString(),
          httpStatus: latestCapture.httpStatus,
        }
      : null,
    capture: latestDownloaded
      ? {
          captureId: latestDownloaded.id,
          status: latestDownloaded.status,
          capturedAt: new Date(latestDownloaded.capturedAt).toISOString(),
          httpStatus: latestDownloaded.httpStatus,
          contentType: latestDownloaded.contentType,
          fileSizeBytes: latestDownloaded.fileSizeBytes,
          fileKey: latestDownloaded.fileKey,
          fileSha256: latestDownloaded.fileSha256,
          normalizedTextSha256: latestDownloaded.normalizedTextSha256,
          normalizerVersion: latestDownloaded.normalizerVersion,
          originalPurged: Boolean(purgeRow),
        }
      : null,
    extraction: extractionRow
      ? {
          extractionId: extractionRow.id,
          extractorVersion: extractionRow.extractorVersion,
          profileId: extractionRow.profileId,
          extractedAt: new Date(extractionRow.extractedAt).toISOString(),
          code: extractionRow.extractedFields.code,
          title: extractionRow.extractedFields.title,
          credits: extractionRow.extractedFields.credits,
          period: extractionRow.extractedFields.period,
          languages: extractionRow.extractedFields.languages,
          contentsLength: extractionRow.extractedFields.contents?.length ?? 0,
          learningOutcomesLength:
            extractionRow.extractedFields.learningOutcomes?.length ?? 0,
          piiRemovedCount: extractionRow.piiRemovedCount,
          piiBreakdown: extractionRow.piiBreakdown as Record<string, number>,
          qualityReport: extractionRow.qualityReport,
        }
      : null,
    evidence: extractionRow
      ? {
          fragmentCount: fragments.length,
          fragmentsByField,
          criticalFieldsCovered,
          piiLeakCount: piiLeaks.length,
          piiLeaks,
        }
      : null,
    review: latestDownloaded
      ? {
          latestDecision,
          inReviewQueue,
          decidedAt: latestReview?.decidedAt
            ? new Date(latestReview.decidedAt).toISOString()
            : null,
          reviewUrlPath: `/equipo/revision?captura=${latestDownloaded.id}#selected-capture`,
        }
      : null,
    checks: {
      policyOk: policy.ok,
      captureOk,
      extractionIntegrityOk,
      extractionCriticalOk,
      piiCleanOk,
      reviewQueueOk,
    },
    batchStatus,
    blockingReasons,
  };
}

function findDuplicates(values: readonly string[]): string[] {
  const counts = new Map<string, number>();
  for (const value of values) {
    counts.set(value, (counts.get(value) ?? 0) + 1);
  }
  return [...counts.entries()]
    .filter(([, count]) => count > 1)
    .map(([value]) => value)
    .sort();
}

function buildHostCadenceAudit(
  attemptsBySource: Map<string, { code: string; attempts: FetchAttemptRow[] }>,
  defaultHost: string,
): Record<string, HostCadenceEntry> {
  const byHost = new Map<
    string,
    { code: string; attemptedAtMs: number; attemptedAt: string }[]
  >();

  for (const { code, attempts } of attemptsBySource.values()) {
    for (const attempt of attempts) {
      const host = (attempt.host || defaultHost).toLowerCase();
      const list = byHost.get(host) ?? [];
      list.push({
        code,
        attemptedAtMs: new Date(attempt.attemptedAt).getTime(),
        attemptedAt: new Date(attempt.attemptedAt).toISOString(),
      });
      byHost.set(host, list);
    }
  }

  if (byHost.size === 0) {
    byHost.set(defaultHost.toLowerCase(), []);
  }

  const audit: Record<string, HostCadenceEntry> = {};
  for (const [host, rows] of byHost.entries()) {
    const sorted = [...rows].sort((a, b) => a.attemptedAtMs - b.attemptedAtMs);
    const transitions: HostCadenceEntry["transitions"] = [];
    let minDelta: number | null = null;
    let crossGuideTransitions = 0;

    for (let i = 1; i < sorted.length; i++) {
      const prev = sorted[i - 1];
      const curr = sorted[i];
      if (!prev || !curr) continue;
      const delta = curr.attemptedAtMs - prev.attemptedAtMs;
      const crossGuide = prev.code !== curr.code;
      if (crossGuide) crossGuideTransitions++;
      if (minDelta === null || delta < minDelta) minDelta = delta;
      transitions.push({
        fromCode: prev.code,
        toCode: curr.code,
        crossGuide,
        attemptedAtDeltaMs: delta,
      });
    }

    audit[host] = {
      policyMinIntervalSeconds: UAM_MIN_INTERVAL_SECONDS,
      attemptCount: sorted.length,
      minTransitionDeltaMs: minDelta,
      crossGuideTransitions,
      transitions,
      note: "HostRateLimiter enforces 5 s spacing per HTTP request start in-process; fetch_attempt.attemptedAt records PostgreSQL insertion after response completion.",
    };
  }
  return audit;
}

function summarizeQuality(
  guides: readonly GuideInspection[],
): BatchVerificationManifest["qualitySummary"] {
  let cleanQualityCount = 0;
  let needsReviewCount = 0;
  const missingFieldCounts: Record<string, number> = {};
  const doubtfulFieldCounts: Record<string, number> = {};
  let minFragments: number | null = null;
  let maxFragments: number | null = null;
  let minPii: number | null = null;
  let maxPii: number | null = null;
  let totalPiiRemoved = 0;
  let totalPiiLeaks = 0;

  for (const guide of guides) {
    if (!guide.extraction || !guide.evidence) continue;
    if (guide.extraction.qualityReport.needsReview) {
      needsReviewCount++;
    } else {
      cleanQualityCount++;
    }
    for (const field of guide.extraction.qualityReport.missingFields) {
      missingFieldCounts[field] = (missingFieldCounts[field] ?? 0) + 1;
    }
    for (const issue of guide.extraction.qualityReport.doubtfulFields) {
      doubtfulFieldCounts[issue.field] =
        (doubtfulFieldCounts[issue.field] ?? 0) + 1;
    }
    const fragCount = guide.evidence.fragmentCount;
    minFragments =
      minFragments === null ? fragCount : Math.min(minFragments, fragCount);
    maxFragments =
      maxFragments === null ? fragCount : Math.max(maxFragments, fragCount);

    const pii = guide.extraction.piiRemovedCount;
    minPii = minPii === null ? pii : Math.min(minPii, pii);
    maxPii = maxPii === null ? pii : Math.max(maxPii, pii);
    totalPiiRemoved += pii;
    totalPiiLeaks += guide.evidence.piiLeakCount;
  }

  return {
    cleanQualityCount,
    needsReviewCount,
    missingFieldCounts,
    doubtfulFieldCounts,
    fragmentCountRange:
      minFragments !== null && maxFragments !== null
        ? { min: minFragments, max: maxFragments }
        : null,
    piiRemovedRange:
      minPii !== null && maxPii !== null ? { min: minPii, max: maxPii } : null,
    totalPiiRemoved,
    totalPiiLeaks,
  };
}

function readManifestReferences(manifestPath: string): {
  guides: ManifestGuideRef[];
  listingUrl?: string;
} {
  const parsed = JSON.parse(readFileSync(manifestPath, "utf8")) as {
    scope?: { listingUrl?: string };
    guides?: unknown[];
    verification?: { scope?: { listingUrl?: string }; guides?: unknown[] };
    enqueue?: { scope?: { listingUrl?: string }; guides?: unknown[] };
  };
  const rawGuides =
    parsed.guides ??
    parsed.enqueue?.guides ??
    parsed.verification?.guides ??
    [];
  if (!Array.isArray(rawGuides) || rawGuides.length === 0) {
    fail("Manifest file contains no guide entries");
  }
  const guides: ManifestGuideRef[] = [];
  for (const item of rawGuides) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    const code = typeof row.code === "string" ? row.code.trim() : "";
    const guideUrl =
      typeof row.guideUrl === "string" ? row.guideUrl.trim() : "";
    const title =
      typeof row.title === "string"
        ? row.title.trim()
        : typeof row.discoveredTitle === "string"
          ? row.discoveredTitle.trim()
          : "";
    if (!code || !guideUrl) {
      fail("Manifest guide entry is missing code or guideUrl");
    }
    guides.push({
      code,
      title,
      courseYear: typeof row.courseYear === "string" ? row.courseYear : null,
      credits:
        typeof row.credits === "string"
          ? row.credits
          : typeof row.discoveredCredits === "string"
            ? row.discoveredCredits
            : null,
      period:
        typeof row.period === "string"
          ? row.period
          : typeof row.discoveredPeriod === "string"
            ? row.discoveredPeriod
            : null,
      language: typeof row.language === "string" ? row.language : null,
      guideUrl,
      sourceId: typeof row.sourceId === "string" ? row.sourceId : null,
      fetchJobId: typeof row.fetchJobId === "string" ? row.fetchJobId : null,
      extractJobId:
        typeof row.extractJobId === "string" ? row.extractJobId : null,
    });
  }
  return {
    guides,
    listingUrl:
      parsed.scope?.listingUrl ??
      parsed.enqueue?.scope?.listingUrl ??
      parsed.verification?.scope?.listingUrl,
  };
}

async function discoverValidatedGuides(
  options: UamPilotBatchCliOptions,
  deps: {
    now: () => number;
    sleep: (ms: number) => Promise<void>;
    fetchFn?: typeof fetch;
    rateLimiter?: HostRateLimiter;
    robotsCache?: RobotsCache;
    allowPrivateAddresses: boolean;
  },
): Promise<{
  listingUrl: string;
  guides: ManifestGuideRef[];
  droppedTeacherCells: number;
  cooldownWaitedBeforeMs: number;
  discoveryFinishedAtMs: number;
}> {
  const baseUrl = options.uamBaseUrl ?? UAM_DEFAULT_BASE_URL;
  const listingUrl = buildUamListingUrl({
    baseUrl,
    academicYear: options.academicYear,
    centreCode: options.centreCode,
    planCode: options.planCode,
  });
  const targetHost = normalizeHost(listingUrl);

  const existingSummaries = await listSourceSummaries();
  const waitBeforeMs = computeHostCooldownRemainingMs(
    existingSummaries,
    targetHost,
    UAM_MIN_INTERVAL_SECONDS,
    deps.now(),
  );
  if (waitBeforeMs > 0) {
    if (options.noWaitCooldown) {
      fail(
        `Host cooldown active for ${targetHost} (${waitBeforeMs} ms remaining)`,
      );
    }
    await deps.sleep(waitBeforeMs);
  }

  const discovery = await discoverUamGuides({
    baseUrl,
    academicYear: options.academicYear,
    centreCode: options.centreCode,
    planCode: options.planCode,
    minIntervalSeconds: UAM_MIN_INTERVAL_SECONDS,
    fetchFn: deps.fetchFn,
    rateLimiter: deps.rateLimiter,
    robotsCache: deps.robotsCache,
    now: deps.now,
    sleep: deps.sleep,
    allowPrivateAddresses: deps.allowPrivateAddresses,
  });

  if (discovery.outcome !== "ok") {
    fail(
      `UAM discovery failed (${discovery.outcome}: ${discovery.errorCode}) for centre=${options.centreCode}, plan=${options.planCode}, year=${options.academicYear}`,
    );
  }

  const guides = validateDiscoveredUamGuides(discovery.guides, {
    academicYear: options.academicYear,
    centreCode: options.centreCode,
    planCode: options.planCode,
    baseUrl: options.uamBaseUrl,
  });

  return {
    listingUrl: discovery.listingUrl,
    guides,
    droppedTeacherCells: discovery.droppedTeacherCells,
    cooldownWaitedBeforeMs: waitBeforeMs,
    discoveryFinishedAtMs: deps.now(),
  };
}

async function buildVerificationManifest(input: {
  command: "preflight" | "verify" | "run";
  dbEnv: ValidatedDatabaseEnv;
  institution: ResolvedInstitution;
  options: UamPilotBatchCliOptions;
  listingUrl: string;
  discoverySource: "live" | "manifest";
  droppedTeacherCells: number | null;
  guides: ManifestGuideRef[];
  includeJobInfo: boolean;
  now: () => number;
}): Promise<BatchVerificationManifest> {
  const [summaries, reviewQueue] = await Promise.all([
    listSourceSummaries(),
    listReviewQueue(),
  ]);
  const summaryByUrl = new Map(summaries.map((row) => [row.source.url, row]));
  const reviewQueueIds = new Set(reviewQueue.map((row) => row.id));
  const attemptsBySource = new Map<
    string,
    { code: string; attempts: FetchAttemptRow[] }
  >();

  const inspected: GuideInspection[] = [];
  for (const guide of input.guides) {
    const state = await inspectOneGuide(
      guide,
      input.institution.id,
      summaryByUrl,
      reviewQueueIds,
      attemptsBySource,
    );
    if (input.includeJobInfo && (guide.fetchJobId || guide.extractJobId)) {
      let fetchJob: NonNullable<GuideInspection["jobs"]>["fetchJob"] = null;
      let extractJob: NonNullable<GuideInspection["jobs"]>["extractJob"] = null;
      if (guide.fetchJobId) {
        const info = await getJobInfo(sourceFetchJob, guide.fetchJobId);
        fetchJob = {
          jobId: guide.fetchJobId,
          status: info?.status ?? "not_found",
          retryCount: info?.retryCount ?? null,
          completedOn: info?.completedOn
            ? new Date(info.completedOn).toISOString()
            : null,
        };
      }
      if (guide.extractJobId) {
        const info = await getJobInfo(sourceExtractJob, guide.extractJobId);
        extractJob = {
          jobId: guide.extractJobId,
          status: info?.status ?? "not_found",
          retryCount: info?.retryCount ?? null,
          completedOn: info?.completedOn
            ? new Date(info.completedOn).toISOString()
            : null,
        };
      }
      state.jobs = { fetchJob, extractJob };
    }
    inspected.push(state);
  }

  const duplicateDiscoveredCodes = findDuplicates(
    input.guides.map((g) => g.code),
  );
  const duplicateGuideUrls = findDuplicates(
    input.guides.map((g) => g.guideUrl),
  );
  const duplicateSourceIds = findDuplicates(
    inspected.map((g) => g.sourceId).filter((id): id is string => Boolean(id)),
  );
  const duplicateExtractedCodes = findDuplicates(
    inspected
      .map((g) => g.extraction?.code?.trim())
      .filter((code): code is string => Boolean(code)),
  );
  const mismatchedExtractedCodes = inspected
    .filter((g) => g.extraction && g.extraction.code?.trim() !== g.code)
    .map((g) => g.code);
  const hasDuplicates =
    duplicateDiscoveredCodes.length > 0 ||
    duplicateGuideUrls.length > 0 ||
    duplicateSourceIds.length > 0 ||
    duplicateExtractedCodes.length > 0 ||
    mismatchedExtractedCodes.length > 0;

  const counts = {
    discovered: inspected.length,
    expectedCount: input.options.expectedCount ?? null,
    expectedCountMatches:
      input.options.expectedCount !== undefined
        ? inspected.length === input.options.expectedCount
        : null,
    registered: inspected.filter((g) => g.registered).length,
    captured: inspected.filter((g) => g.capture !== null).length,
    extracted: inspected.filter((g) => g.extraction !== null).length,
    readyForReview: inspected.filter(
      (g) => g.batchStatus === "ready_for_review",
    ).length,
    inReview: inspected.filter((g) => g.batchStatus === "in_review").length,
    reviewed: inspected.filter((g) => g.batchStatus === "reviewed").length,
    extractionInvalid: inspected.filter(
      (g) => g.batchStatus === "extraction_invalid",
    ).length,
    absent: inspected.filter((g) => g.batchStatus === "absent").length,
    inReviewQueue: inspected.filter((g) => g.review?.inReviewQueue).length,
  };

  const qualitySummary = summarizeQuality(inspected);
  const defaultHost = normalizeHost(input.listingUrl);
  const hostCadenceAudit = buildHostCadenceAudit(attemptsBySource, defaultHost);
  const expectedOk =
    counts.expectedCountMatches === null || counts.expectedCountMatches;

  const allCleanReady =
    inspected.length > 0 &&
    expectedOk &&
    !hasDuplicates &&
    qualitySummary.totalPiiLeaks === 0 &&
    counts.readyForReview === inspected.length;

  const allPendingInReviewQueue =
    inspected.length > 0 &&
    expectedOk &&
    !hasDuplicates &&
    qualitySummary.totalPiiLeaks === 0 &&
    counts.absent === 0 &&
    counts.extractionInvalid === 0 &&
    counts.reviewed === 0 &&
    counts.readyForReview + counts.inReview === inspected.length &&
    counts.inReviewQueue === inspected.length;

  return {
    schemaVersion: 1,
    command: input.command,
    generatedAt: new Date(input.now()).toISOString(),
    environment: { ...input.dbEnv, nodeVersion: process.versions.node },
    scope: {
      policyId: "FU-02",
      connector: UAM_CONNECTOR_ID,
      extractorVersion: EXPECTED_UAM_EXTRACTOR_VERSION,
      normalizerVersion: UAM_NORMALIZER_VERSION,
      minIntervalSeconds: UAM_MIN_INTERVAL_SECONDS,
      legalNoticeUrl: UAM_LEGAL_NOTICE_URL,
      institution: input.institution,
      academicYear: input.options.academicYear,
      sigmaAcademicYear: toSigmaAcademicYear(input.options.academicYear),
      centreCode: input.options.centreCode,
      planCode: input.options.planCode,
      listingUrl: input.listingUrl,
      discoverySource: input.discoverySource,
      droppedTeacherCells: input.droppedTeacherCells,
    },
    counts,
    duplicates: {
      duplicateDiscoveredCodes,
      duplicateGuideUrls,
      duplicateSourceIds,
      duplicateExtractedCodes,
      mismatchedExtractedCodes,
      hasDuplicates,
    },
    qualitySummary,
    hostCadenceAudit,
    reviewQueueUrlPath: "/equipo/revision",
    allCleanReady,
    allPendingInReviewQueue,
    guides: inspected,
    humanReviewReminder:
      "Nunca revisa, publica ni rechaza automáticamente. Revisa campos, citas y ausencia de PII con cuenta de equipo y 2FA en /equipo/fuentes y /equipo/revision.",
  };
}

async function enqueueBatchGuides(input: {
  guides: ManifestGuideRef[];
  institutionId: string;
  options: {
    retryFailed: boolean;
    retryUnavailable: boolean;
    refresh: boolean;
    allowPrivateAddresses: boolean;
    maxNewFetchesPerRun?: number;
  };
}): Promise<(ManifestGuideRef & EnqueueGuideOutcome)[]> {
  const [initialSummaries, reviewQueue] = await Promise.all([
    listSourceSummaries(),
    listReviewQueue(),
  ]);
  const summaryByUrl = new Map(
    initialSummaries.map((row) => [row.source.url, row]),
  );
  const reviewQueueIds = new Set(reviewQueue.map((row) => row.id));
  const attemptsScratch = new Map<
    string,
    { code: string; attempts: FetchAttemptRow[] }
  >();
  const results: (ManifestGuideRef & EnqueueGuideOutcome)[] = [];
  let newFetchBudgetUsed = 0;

  for (const guide of input.guides) {
    let preexisting = false;
    let sourceRow = summaryByUrl.get(guide.guideUrl)?.source ?? null;

    if (sourceRow) {
      preexisting = true;
    } else {
      try {
        sourceRow = await registerSource({
          institutionId: input.institutionId,
          url: guide.guideUrl,
          kind: "html",
          connector: UAM_CONNECTOR_ID,
          minIntervalSeconds: UAM_MIN_INTERVAL_SECONDS,
          legalNoticeUrl: UAM_LEGAL_NOTICE_URL,
          ...(input.options.allowPrivateAddresses
            ? { allowPrivateAddresses: true }
            : {}),
        });
        summaryByUrl.set(guide.guideUrl, {
          source: sourceRow,
          lastAttempt: null,
          captureCount: 0,
        });
      } catch (error) {
        const causeCode = (error as { cause?: { code?: string } })?.cause?.code;
        if (causeCode !== "23505") throw error;
        preexisting = true;
        const fresh = await listSourceSummaries();
        const found = fresh.find((row) => row.source.url === guide.guideUrl);
        if (!found) {
          fail(
            `Unique conflict registering ${guide.code}, but source was not found on reload`,
          );
        }
        sourceRow = found.source;
        summaryByUrl.set(guide.guideUrl, found);
      }
    }

    const state = await inspectOneGuide(
      guide,
      input.institutionId,
      summaryByUrl,
      reviewQueueIds,
      attemptsScratch,
    );
    const { action, retryEligible } = planGuideAction(state, {
      retryFailed: input.options.retryFailed,
      retryUnavailable: input.options.retryUnavailable,
      refresh: input.options.refresh,
    });

    if (action === "blocked_by_policy") {
      results.push({
        ...guide,
        sourceId: sourceRow.id,
        preexisting,
        action,
        outcome: "blocked_by_policy",
        retried: false,
        refreshed: false,
        retryEligible: false,
        captureId: state.capture?.captureId ?? null,
        extractionId: state.extraction?.extractionId ?? null,
        fetchJobId: null,
        extractJobId: null,
        policyIssues: state.policy.issues,
        lastAttemptOutcome: state.lastAttempt?.outcome ?? null,
        lastErrorCode: state.lastAttempt?.errorCode ?? null,
      });
      continue;
    }

    if (
      action === "already_reviewed" ||
      action === "already_captured_and_extracted" ||
      action === "already_attempted"
    ) {
      results.push({
        ...guide,
        sourceId: sourceRow.id,
        preexisting,
        action,
        outcome: action,
        retried: false,
        refreshed: false,
        retryEligible,
        captureId: state.capture?.captureId ?? null,
        extractionId: state.extraction?.extractionId ?? null,
        fetchJobId: null,
        extractJobId: null,
        policyIssues: [],
        lastAttemptOutcome: state.lastAttempt?.outcome ?? null,
        lastErrorCode: state.lastAttempt?.errorCode ?? null,
      });
      continue;
    }

    if (action === "enqueue_extract") {
      const captureId = state.capture?.captureId;
      if (!captureId) {
        fail(`Cannot enqueue extract without captureId for ${guide.code}`);
      }
      const queued = await enqueue(sourceExtractJob, { captureId });
      results.push({
        ...guide,
        sourceId: sourceRow.id,
        preexisting,
        action,
        outcome: queued.enqueued ? "extract_enqueued" : "extract_duplicate",
        retried: false,
        refreshed: false,
        retryEligible: false,
        captureId,
        extractionId: state.extraction?.extractionId ?? null,
        fetchJobId: null,
        extractJobId: queued.enqueued ? queued.jobId : null,
        policyIssues: [],
        lastAttemptOutcome: state.lastAttempt?.outcome ?? null,
        lastErrorCode: state.lastAttempt?.errorCode ?? null,
      });
      continue;
    }

    if (
      input.options.maxNewFetchesPerRun !== undefined &&
      newFetchBudgetUsed >= input.options.maxNewFetchesPerRun
    ) {
      results.push({
        ...guide,
        sourceId: sourceRow.id,
        preexisting,
        action,
        outcome: "deferred_by_limit",
        retried: false,
        refreshed: false,
        retryEligible,
        captureId: state.capture?.captureId ?? null,
        extractionId: state.extraction?.extractionId ?? null,
        fetchJobId: null,
        extractJobId: null,
        policyIssues: [],
        lastAttemptOutcome: state.lastAttempt?.outcome ?? null,
        lastErrorCode: state.lastAttempt?.errorCode ?? null,
      });
      continue;
    }

    const queued = await enqueue(sourceFetchJob, { sourceId: sourceRow.id });
    if (queued.enqueued) {
      newFetchBudgetUsed += 1;
    }
    const hadPriorAttempt = state.attemptCount > 0 || state.captureCount > 0;
    results.push({
      ...guide,
      sourceId: sourceRow.id,
      preexisting,
      action,
      outcome: queued.enqueued ? "enqueued" : "duplicate",
      retried: hadPriorAttempt && !input.options.refresh,
      refreshed: input.options.refresh && Boolean(state.capture),
      retryEligible,
      captureId: state.capture?.captureId ?? null,
      extractionId: state.extraction?.extractionId ?? null,
      fetchJobId: queued.enqueued ? queued.jobId : null,
      extractJobId: null,
      policyIssues: [],
      lastAttemptOutcome: state.lastAttempt?.outcome ?? null,
      lastErrorCode: state.lastAttempt?.errorCode ?? null,
    });
  }

  return results;
}

function summarizeEnqueueCounts(
  rows: readonly EnqueueGuideOutcome[],
): BatchEnqueueManifest["counts"] {
  return {
    discovered: rows.length,
    enqueuedFetch: rows.filter((r) => r.outcome === "enqueued").length,
    duplicateFetch: rows.filter((r) => r.outcome === "duplicate").length,
    deferredByLimit: rows.filter((r) => r.outcome === "deferred_by_limit")
      .length,
    enqueuedExtract: rows.filter((r) => r.outcome === "extract_enqueued")
      .length,
    duplicateExtract: rows.filter((r) => r.outcome === "extract_duplicate")
      .length,
    alreadyCapturedAndExtracted: rows.filter(
      (r) => r.outcome === "already_captured_and_extracted",
    ).length,
    alreadyReviewed: rows.filter((r) => r.outcome === "already_reviewed")
      .length,
    alreadyAttempted: rows.filter((r) => r.outcome === "already_attempted")
      .length,
    blockedByPolicy: rows.filter((r) => r.outcome === "blocked_by_policy")
      .length,
  };
}

/**
 * Renders a concise, secret-free, PII-free Markdown summary of a verification
 * manifest for team inspection (e.g. GitHub Actions summary or operator docs).
 */
export function renderBatchSummaryMarkdown(
  manifest: BatchVerificationManifest,
): string {
  const lines: string[] = [
    `### Lote UAM SIGMA · Centro \`${manifest.scope.centreCode}\` · Plan \`${manifest.scope.planCode}\` · Curso \`${manifest.scope.academicYear}\` (\`${manifest.scope.policyId}\`)`,
    "",
    `- Institución: ${manifest.scope.institution.name} (\`${manifest.scope.institution.id}\`)`,
    `- Conector / Extractor / Normalizador: \`${manifest.scope.connector}\` · \`${manifest.scope.extractorVersion}\` · \`${manifest.scope.normalizerVersion}\``,
    `- Descubiertas: **${manifest.counts.discovered}**${manifest.counts.expectedCount !== null ? ` (esperadas: ${manifest.counts.expectedCount})` : ""} · Registradas: **${manifest.counts.registered}** · Capturadas: **${manifest.counts.captured}** · Extraídas: **${manifest.counts.extracted}**`,
    `- Estados: **${manifest.counts.readyForReview}** listas · **${manifest.counts.inReview}** en revisión · **${manifest.counts.reviewed}** revisadas · **${manifest.counts.extractionInvalid}** extracción inválida · **${manifest.counts.absent}** ausentes`,
    `- Cola \`/equipo/revision\`: **${manifest.counts.inReviewQueue}/${manifest.counts.discovered}** presentes · Duplicados/mezclas: **${manifest.duplicates.hasDuplicates ? "SÍ" : "0"}** · PII eliminada: **${manifest.qualitySummary.totalPiiRemoved}** · Fugas PII: **${manifest.qualitySummary.totalPiiLeaks}**`,
    `- Calidad: \`needsReview=false\`: **${manifest.qualitySummary.cleanQualityCount}** · \`needsReview=true\`: **${manifest.qualitySummary.needsReviewCount}**${manifest.qualitySummary.fragmentCountRange ? ` · Fragmentos/guía: **${manifest.qualitySummary.fragmentCountRange.min}–${manifest.qualitySummary.fragmentCountRange.max}**` : ""}`,
    "",
    "| Código | Estado | Título extraído | Créditos | Periodo | Idiomas | Frag. | PII | `captureId` | Incidencias |",
    "| --- | --- | --- | --- | --- | --- | ---: | ---: | --- | --- |",
  ];

  for (const g of manifest.guides) {
    const title = (g.extraction?.title ?? g.discoveredTitle).replaceAll(
      "|",
      "/",
    );
    const credits = g.extraction?.credits
      ? `${g.extraction.credits.value} ${g.extraction.credits.system}`
      : "—";
    const period = (g.extraction?.period ?? "—").replaceAll("|", "/");
    const langs =
      g.extraction && g.extraction.languages.length > 0
        ? g.extraction.languages.join(", ").replaceAll("|", "/")
        : "—";
    const frags = g.evidence ? String(g.evidence.fragmentCount) : "0";
    const pii = g.extraction ? String(g.extraction.piiRemovedCount) : "0";
    const captureId = g.capture ? `\`${g.capture.captureId}\`` : "—";
    const reasons =
      g.blockingReasons.length > 0
        ? g.blockingReasons.join(", ").replaceAll("|", "/")
        : "—";
    lines.push(
      `| \`${g.code}\` | \`${g.batchStatus}\` | ${title} | ${credits} | ${period} | ${langs} | ${frags} | ${pii} | ${captureId} | ${reasons} |`,
    );
  }

  return `${lines.join("\n")}\n`;
}

export function renderEnqueueSummaryMarkdown(
  manifest: BatchEnqueueManifest,
): string {
  const lines: string[] = [
    `### Encolado lote UAM SIGMA · Centro \`${manifest.scope.centreCode}\` · Plan \`${manifest.scope.planCode}\` · Curso \`${manifest.scope.academicYear}\` (\`${manifest.scope.policyId}\`)`,
    "",
    `- Institución: ${manifest.scope.institution.name} (\`${manifest.scope.institution.id}\`)`,
    `- Descubiertas: **${manifest.counts.discovered}** · Encoladas fetch: **${manifest.counts.enqueuedFetch}** (duplicadas en cola: ${manifest.counts.duplicateFetch}) · Solo extracción: **${manifest.counts.enqueuedExtract}** (duplicadas: ${manifest.counts.duplicateExtract})`,
    `- Ya capturadas y extraídas: **${manifest.counts.alreadyCapturedAndExtracted}** · Ya revisadas: **${manifest.counts.alreadyReviewed}** · Intentadas previas: **${manifest.counts.alreadyAttempted}** · Bloqueadas por política: **${manifest.counts.blockedByPolicy}**`,
    "",
    "| Código | Resultado | `sourceId` | `fetchJobId` | `extractJobId` | Incidencias |",
    "| --- | --- | --- | --- | --- | --- |",
  ];
  for (const g of manifest.guides) {
    const issues = [
      ...g.policyIssues,
      ...(g.lastErrorCode ? [g.lastErrorCode] : []),
    ];
    lines.push(
      `| \`${g.code}\` | \`${g.outcome}\` | ${g.sourceId ? `\`${g.sourceId}\`` : "—"} | ${g.fetchJobId ? `\`${g.fetchJobId}\`` : "—"} | ${g.extractJobId ? `\`${g.extractJobId}\`` : "—"} | ${issues.length > 0 ? issues.join(", ") : "—"} |`,
    );
  }
  return `${lines.join("\n")}\n`;
}

export type UamPilotBatchExecutionResult =
  | { exitCode: number; payload: BatchVerificationManifest }
  | { exitCode: number; payload: BatchEnqueueManifest }
  | { exitCode: number; payload: BatchRunResult };

/**
 * Executes one bounded UAM pilot batch operation (`preflight`, `enqueue`,
 * `run`, or `verify`) using strictly `ea_app`, `discoverUamGuides`, canonical
 * `registerSource`, `sources.fetch` / `sources.extract`, and `listReviewQueue()`.
 */
export async function executeUamPilotBatch(
  options: UamPilotBatchCliOptions,
  deps: UamBatchDependencies = {},
): Promise<UamPilotBatchExecutionResult> {
  const dbEnv = validateBatchDatabaseUrl(
    process.env.DATABASE_URL,
    options.allowLocalTest,
  );
  const now = deps.now ?? (() => Date.now());
  const sleep = deps.sleep ?? defaultSleep;
  const allowPrivateAddresses =
    deps.allowPrivateAddresses ?? options.allowLocalTest;
  const rateLimiter = deps.rateLimiter;
  const robotsCache = deps.robotsCache;

  const institution = await resolveUamInstitution(options.institutionId);

  if (options.mode === "preflight") {
    const discovered = await discoverValidatedGuides(options, {
      now,
      sleep,
      fetchFn: deps.fetchFn,
      rateLimiter,
      robotsCache,
      allowPrivateAddresses,
    });
    const manifest = await buildVerificationManifest({
      command: "preflight",
      dbEnv,
      institution,
      options,
      listingUrl: discovered.listingUrl,
      discoverySource: "live",
      droppedTeacherCells: discovered.droppedTeacherCells,
      guides: discovered.guides,
      includeJobInfo: false,
      now,
    });
    const policyBlocked = manifest.guides.some(
      (g) => g.registered && !g.policy.ok,
    );
    writeOptionalOutputs(options, manifest, manifest);
    return { exitCode: policyBlocked ? 2 : 0, payload: manifest };
  }

  if (options.mode === "verify") {
    let guides: ManifestGuideRef[];
    let listingUrl: string;
    let discoverySource: "live" | "manifest";
    let droppedTeacherCells: number | null = null;

    if (options.offline && options.manifestPath) {
      const fromFile = readManifestReferences(options.manifestPath);
      guides = fromFile.guides;
      listingUrl =
        fromFile.listingUrl ??
        buildUamListingUrl({
          baseUrl: options.uamBaseUrl ?? UAM_DEFAULT_BASE_URL,
          academicYear: options.academicYear,
          centreCode: options.centreCode,
          planCode: options.planCode,
        });
      discoverySource = "manifest";
    } else {
      const discovered = await discoverValidatedGuides(options, {
        now,
        sleep,
        fetchFn: deps.fetchFn,
        rateLimiter,
        robotsCache,
        allowPrivateAddresses,
      });
      const manifestJobByCode = new Map<
        string,
        { fetchJobId: string | null; extractJobId: string | null }
      >();
      if (options.manifestPath) {
        const fromFile = readManifestReferences(options.manifestPath);
        for (const item of fromFile.guides) {
          manifestJobByCode.set(item.code, {
            fetchJobId: item.fetchJobId ?? null,
            extractJobId: item.extractJobId ?? null,
          });
        }
      }
      guides = discovered.guides.map((g) => ({
        ...g,
        ...(manifestJobByCode.get(g.code) ?? {}),
      }));
      listingUrl = discovered.listingUrl;
      discoverySource = "live";
      droppedTeacherCells = discovered.droppedTeacherCells;
    }

    const manifest = await buildVerificationManifest({
      command: "verify",
      dbEnv,
      institution,
      options,
      listingUrl,
      discoverySource,
      droppedTeacherCells,
      guides,
      includeJobInfo: Boolean(options.manifestPath),
      now,
    });
    writeOptionalOutputs(options, manifest, manifest);
    const ok = manifest.allCleanReady || manifest.allPendingInReviewQueue;
    return { exitCode: ok ? 0 : 2, payload: manifest };
  }

  // Enqueue or Run: start with live discovery of the bounded academic scope.
  const discovered = await discoverValidatedGuides(options, {
    now,
    sleep,
    fetchFn: deps.fetchFn,
    rateLimiter,
    robotsCache,
    allowPrivateAddresses,
  });

  if (
    options.expectedCount !== undefined &&
    discovered.guides.length !== options.expectedCount
  ) {
    fail(
      `Expected ${options.expectedCount} discovered UAM guides, got ${discovered.guides.length}`,
    );
  }

  const enqueueResults = await enqueueBatchGuides({
    guides: discovered.guides,
    institutionId: institution.id,
    options: {
      retryFailed: options.retryFailed,
      retryUnavailable: options.retryUnavailable,
      refresh: options.refresh,
      allowPrivateAddresses,
    },
  });
  const enqueueCounts = summarizeEnqueueCounts(enqueueResults);

  // In standalone `enqueue` mode, if any fetch job was queued, wait the
  // remaining 5 s slot after the discovery GET so an immediately-triggered
  // remote worker never hits the UAM host faster than 1 req / 5 s.
  let cooldownAfterDiscoveryMs = 0;
  if (
    options.mode === "enqueue" &&
    (enqueueCounts.enqueuedFetch > 0 || enqueueCounts.duplicateFetch > 0)
  ) {
    const remaining = Math.max(
      0,
      discovered.discoveryFinishedAtMs +
        UAM_MIN_INTERVAL_SECONDS * 1000 -
        now(),
    );
    if (remaining > 0 && !options.noWaitCooldown) {
      await sleep(remaining);
      cooldownAfterDiscoveryMs = remaining;
    }
  }

  const enqueueSection: Omit<
    BatchEnqueueManifest,
    "schemaVersion" | "command"
  > = {
    generatedAt: new Date(now()).toISOString(),
    environment: { ...dbEnv, nodeVersion: process.versions.node },
    scope: {
      policyId: "FU-02",
      connector: UAM_CONNECTOR_ID,
      extractorVersion: EXPECTED_UAM_EXTRACTOR_VERSION,
      normalizerVersion: UAM_NORMALIZER_VERSION,
      minIntervalSeconds: UAM_MIN_INTERVAL_SECONDS,
      legalNoticeUrl: UAM_LEGAL_NOTICE_URL,
      institution,
      academicYear: options.academicYear,
      sigmaAcademicYear: toSigmaAcademicYear(options.academicYear),
      centreCode: options.centreCode,
      planCode: options.planCode,
      listingUrl: discovered.listingUrl,
      droppedTeacherCells: discovered.droppedTeacherCells,
    },
    options: {
      retryFailed: options.retryFailed,
      retryUnavailable: options.retryUnavailable,
      refresh: options.refresh,
      expectedCount: options.expectedCount ?? null,
    },
    counts: enqueueCounts,
    cooldownWaitedMs: {
      beforeDiscovery: discovered.cooldownWaitedBeforeMs,
      afterDiscovery: cooldownAfterDiscoveryMs,
    },
    guides: enqueueResults,
  };

  if (options.mode === "enqueue") {
    const payload: BatchEnqueueManifest = {
      schemaVersion: 1,
      command: "enqueue",
      ...enqueueSection,
    };
    writeOptionalOutputs(options, payload, null);
    return {
      exitCode: enqueueCounts.blockedByPolicy > 0 ? 2 : 0,
      payload,
    };
  }

  // `run` mode: drain ONLY `sources.fetch` and `sources.extract` sequentially
  // using the exact production handlers and the SAME shared rateLimiter +
  // robotsCache used during discovery.
  const sourceFetchOptions: ConnectorFetchOptions = {
    ...(rateLimiter ? { rateLimiter } : {}),
    ...(robotsCache ? { robotsCache } : {}),
    now,
    sleep,
    allowPrivateAddresses,
    ...(deps.fetchFn ? { fetchFn: deps.fetchFn } : {}),
    ...(deps.files ? { files: deps.files } : {}),
    ...(deps.fetchMaxAttempts !== undefined
      ? { maxAttempts: deps.fetchMaxAttempts }
      : {}),
    ...(deps.fetchBaseBackoffMs !== undefined
      ? { baseBackoffMs: deps.fetchBaseBackoffMs }
      : {}),
    ...(deps.fetchRequestTimeoutMs !== undefined
      ? { requestTimeoutMs: deps.fetchRequestTimeoutMs }
      : {}),
  };

  const batchHandlers = createHandlers({
    sourceFetch: sourceFetchOptions,
    ...(deps.files ? { sourceExtract: { files: deps.files } } : {}),
  }).filter(
    (h) =>
      h.job.name === sourceFetchJob.name ||
      h.job.name === sourceExtractJob.name,
  );

  const drainPasses: BatchRunResult["drainPasses"] = [];
  const initialDrain = await drain(batchHandlers);
  drainPasses.push({
    pass: 1,
    reason: "initial",
    retriedCodes: [],
    completed: initialDrain.completed,
    failed: initialDrain.failed,
  });

  // Optional polite recovery passes for transient `failed`/`retryable_error`
  // outcomes only (never retries `reserved`, `robots_disallowed`, or `404`).
  let latestRefs: ManifestGuideRef[] = enqueueResults;
  for (let pass = 1; pass <= options.recoveryPasses; pass++) {
    const midVerify = await buildVerificationManifest({
      command: "run",
      dbEnv,
      institution,
      options,
      listingUrl: discovered.listingUrl,
      discoverySource: "live",
      droppedTeacherCells: discovered.droppedTeacherCells,
      guides: latestRefs,
      includeJobInfo: false,
      now,
    });

    const transientGuides = midVerify.guides.filter(
      (g) =>
        g.batchStatus === "absent" &&
        g.policy.ok &&
        (g.lastAttempt?.outcome === "failed" ||
          g.lastAttempt?.outcome === "retryable_error"),
    );
    const missingExtractionGuides = midVerify.guides.filter(
      (g) =>
        g.batchStatus === "extraction_invalid" &&
        g.policy.ok &&
        g.checks.captureOk &&
        !g.extraction,
    );

    const retrySet = new Set([
      ...transientGuides.map((g) => g.code),
      ...missingExtractionGuides.map((g) => g.code),
    ]);
    if (retrySet.size === 0) break;

    if (transientGuides.length > 0) {
      await sleep(deps.recoveryBackoffMs ?? DEFAULT_RECOVERY_BACKOFF_MS);
    }

    const subsetRefs = discovered.guides.filter((g) => retrySet.has(g.code));
    const retried = await enqueueBatchGuides({
      guides: subsetRefs,
      institutionId: institution.id,
      options: {
        retryFailed: true,
        retryUnavailable: false,
        refresh: false,
        allowPrivateAddresses,
      },
    });

    const retriedByCode = new Map(retried.map((r) => [r.code, r]));
    latestRefs = latestRefs.map((ref) => retriedByCode.get(ref.code) ?? ref);

    const recoveryDrain = await drain(batchHandlers);
    drainPasses.push({
      pass: pass + 1,
      reason: "transient_recovery",
      retriedCodes: [...retrySet].sort(),
      completed: recoveryDrain.completed,
      failed: recoveryDrain.failed,
    });
  }

  const verification = await buildVerificationManifest({
    command: "run",
    dbEnv,
    institution,
    options,
    listingUrl: discovered.listingUrl,
    discoverySource: "live",
    droppedTeacherCells: discovered.droppedTeacherCells,
    guides: latestRefs,
    includeJobInfo: true,
    now,
  });

  const payload: BatchRunResult = {
    schemaVersion: 1,
    command: "run",
    generatedAt: new Date(now()).toISOString(),
    enqueue: enqueueSection,
    drainPasses,
    verification,
  };
  writeOptionalOutputs(options, payload, verification);

  const ok = verification.allCleanReady || verification.allPendingInReviewQueue;
  return { exitCode: ok ? 0 : 2, payload };
}

function writeOptionalOutputs(
  options: UamPilotBatchCliOptions,
  payload: unknown,
  verification: BatchVerificationManifest | null,
): void {
  if (options.manifestPath && options.mode !== "verify") {
    writeFileSync(
      options.manifestPath,
      `${JSON.stringify(payload, null, 2)}\n`,
      { encoding: "utf8", mode: 0o600 },
    );
  }
  if (options.summaryMarkdownPath && verification) {
    writeFileSync(
      options.summaryMarkdownPath,
      renderBatchSummaryMarkdown(verification),
      { encoding: "utf8", mode: 0o600 },
    );
  }
}

export type SyncedSourceTarget = {
  target: SourceSyncTarget;
  dbEnv: ValidatedDatabaseEnv;
  institution: ResolvedInstitution;
  listingUrl: string;
  droppedTeacherCells: number;
  guides: ManifestGuideRef[];
  counts: BatchEnqueueManifest["counts"];
};

/**
 * Discovers, registers canonically, and idempotently enqueues configured
 * bounded UAM targets before the worker drains its queues. Shares the module
 * default rate limiter and robots cache when none are injected so global host
 * spacing (5 s) holds across discovery and all queued fetches.
 */
export async function syncConfiguredSourceTargets(
  targets: readonly SourceSyncTarget[],
  deps: UamBatchDependencies & {
    log?: Logger;
    allowLocalTest?: boolean;
    uamBaseUrl?: string;
  } = {},
): Promise<SyncedSourceTarget[]> {
  if (targets.length === 0) return [];
  const allowLocalTest = deps.allowLocalTest ?? false;
  const dbEnv = validateBatchDatabaseUrl(
    process.env.DATABASE_URL,
    allowLocalTest,
  );
  const now = deps.now ?? (() => Date.now());
  const sleep = deps.sleep ?? defaultSleep;
  const allowPrivateAddresses = deps.allowPrivateAddresses ?? allowLocalTest;
  const synced: SyncedSourceTarget[] = [];

  for (const target of targets) {
    const institution = await resolveUamInstitution(target.institutionId);
    const cliLikeOptions: UamPilotBatchCliOptions = {
      mode: "enqueue",
      format: "json",
      academicYear: target.academicYear,
      centreCode: target.centreCode,
      planCode: target.planCode,
      institutionId: institution.id,
      expectedCount: target.expectedCount,
      retryFailed: target.retryFailed,
      retryUnavailable: target.retryUnavailable,
      refresh: false,
      recoveryPasses: 0,
      noWaitCooldown: false,
      offline: false,
      allowLocalTest,
      uamBaseUrl: deps.uamBaseUrl,
    };

    const discovered = await discoverValidatedGuides(cliLikeOptions, {
      now,
      sleep,
      fetchFn: deps.fetchFn,
      rateLimiter: deps.rateLimiter,
      robotsCache: deps.robotsCache,
      allowPrivateAddresses,
    });

    const enqueueResults = await enqueueBatchGuides({
      guides: discovered.guides,
      institutionId: institution.id,
      options: {
        retryFailed: target.retryFailed,
        retryUnavailable: target.retryUnavailable,
        refresh: false,
        allowPrivateAddresses,
        maxNewFetchesPerRun: target.maxNewFetchesPerRun,
      },
    });
    const counts = summarizeEnqueueCounts(enqueueResults);

    deps.log?.("info", "sources.uam_batch.sync_planned", {
      connector: target.connector,
      academicYear: target.academicYear,
      centreCode: target.centreCode,
      planCode: target.planCode,
      institutionId: institution.id,
      discovered: counts.discovered,
      expectedCount: target.expectedCount ?? null,
      droppedTeacherCells: discovered.droppedTeacherCells,
      enqueuedFetch: counts.enqueuedFetch,
      duplicateFetch: counts.duplicateFetch,
      deferredByLimit: counts.deferredByLimit,
      enqueuedExtract: counts.enqueuedExtract,
      alreadyCapturedAndExtracted: counts.alreadyCapturedAndExtracted,
      alreadyReviewed: counts.alreadyReviewed,
      alreadyAttempted: counts.alreadyAttempted,
      blockedByPolicy: counts.blockedByPolicy,
    });

    synced.push({
      target,
      dbEnv,
      institution,
      listingUrl: discovered.listingUrl,
      droppedTeacherCells: discovered.droppedTeacherCells,
      guides: enqueueResults,
      counts,
    });
  }

  return synced;
}

/**
 * Verifies each previously synced target against PostgreSQL and
 * `listReviewQueue()` (zero extra HTTP traffic) and emits PII-free structured
 * logs for team inspection in Azure Log Analytics.
 */
export async function verifyConfiguredSourceTargets(
  syncedTargets: readonly SyncedSourceTarget[],
  deps: {
    now?: () => number;
    log?: Logger;
    allowLocalTest?: boolean;
    uamBaseUrl?: string;
  } = {},
): Promise<BatchVerificationManifest[]> {
  const now = deps.now ?? (() => Date.now());
  const allowLocalTest = deps.allowLocalTest ?? false;
  const manifests: BatchVerificationManifest[] = [];

  for (const item of syncedTargets) {
    const cliLikeOptions: UamPilotBatchCliOptions = {
      mode: "verify",
      format: "json",
      academicYear: item.target.academicYear,
      centreCode: item.target.centreCode,
      planCode: item.target.planCode,
      institutionId: item.institution.id,
      expectedCount: item.target.expectedCount,
      retryFailed: false,
      retryUnavailable: false,
      refresh: false,
      recoveryPasses: 0,
      noWaitCooldown: false,
      offline: true,
      allowLocalTest,
      uamBaseUrl: deps.uamBaseUrl,
    };

    const manifest = await buildVerificationManifest({
      command: "verify",
      dbEnv: item.dbEnv,
      institution: item.institution,
      options: cliLikeOptions,
      listingUrl: item.listingUrl,
      discoverySource: "manifest",
      droppedTeacherCells: item.droppedTeacherCells,
      guides: item.guides,
      includeJobInfo: true,
      now,
    });

    deps.log?.("info", "sources.uam_batch.verified", {
      connector: item.target.connector,
      academicYear: item.target.academicYear,
      centreCode: item.target.centreCode,
      planCode: item.target.planCode,
      institutionId: item.institution.id,
      discovered: manifest.counts.discovered,
      expectedCount: manifest.counts.expectedCount,
      registered: manifest.counts.registered,
      captured: manifest.counts.captured,
      extracted: manifest.counts.extracted,
      readyForReview: manifest.counts.readyForReview,
      inReview: manifest.counts.inReview,
      reviewed: manifest.counts.reviewed,
      extractionInvalid: manifest.counts.extractionInvalid,
      absent: manifest.counts.absent,
      inReviewQueue: manifest.counts.inReviewQueue,
      hasDuplicates: manifest.duplicates.hasDuplicates,
      totalPiiRemoved: manifest.qualitySummary.totalPiiRemoved,
      totalPiiLeaks: manifest.qualitySummary.totalPiiLeaks,
      cleanQualityCount: manifest.qualitySummary.cleanQualityCount,
      needsReviewCount: manifest.qualitySummary.needsReviewCount,
      minFragments: manifest.qualitySummary.fragmentCountRange?.min ?? null,
      maxFragments: manifest.qualitySummary.fragmentCountRange?.max ?? null,
      allCleanReady: manifest.allCleanReady,
      allPendingInReviewQueue: manifest.allPendingInReviewQueue,
    });

    for (const guide of manifest.guides) {
      deps.log?.("info", "sources.uam_batch.guide", {
        planCode: item.target.planCode,
        code: guide.code,
        batchStatus: guide.batchStatus,
        sourceId: guide.sourceId,
        captureId: guide.capture?.captureId ?? null,
        extractionId: guide.extraction?.extractionId ?? null,
        credits: guide.extraction?.credits
          ? `${guide.extraction.credits.value} ${guide.extraction.credits.system}`
          : null,
        period: guide.extraction?.period ?? null,
        languages: guide.extraction?.languages.join(",") ?? null,
        fragmentCount: guide.evidence?.fragmentCount ?? 0,
        piiRemovedCount: guide.extraction?.piiRemovedCount ?? 0,
        piiLeakCount: guide.evidence?.piiLeakCount ?? 0,
        needsReview: guide.extraction?.qualityReport.needsReview ?? null,
        inReviewQueue: guide.review?.inReviewQueue ?? false,
        latestDecision: guide.review?.latestDecision ?? null,
        blockingReasons:
          guide.blockingReasons.length > 0
            ? guide.blockingReasons.join("|")
            : null,
      });
    }

    manifests.push(manifest);
  }

  return manifests;
}
