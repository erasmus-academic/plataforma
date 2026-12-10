import { setTimeout as delay } from "node:timers/promises";
import type { FileStore } from "@ea/files";
import {
  listAgreements,
  listCalls,
  listEntries,
  listInstitutionsByIds,
  listOffers,
  listProgrammes,
  listPublicInstitutions,
} from "@ea/institutions";
import { enqueue, getJobInfo } from "@ea/jobs";
import {
  discoverUamEpsOfferWorkbook,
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
  normalizeAcademicYear,
  type OfferSheetWarning,
  type ParsedOfferRow,
  type ParsedOfferWorkbook,
  type RobotsCache,
  readReviewOriginal,
  registerSource,
  sourceExtractJob,
  sourceFetchJob,
  UAM_EPS_OFFER_CONNECTOR_ID,
  UAM_EPS_OFFER_LANDING_URL,
  UAM_EPS_OFFER_LEGAL_NOTICE_URL,
  UAM_EPS_OFFER_MIN_INTERVAL_SECONDS,
  UAM_EPS_OFFER_NORMALIZER_VERSION,
  UAM_EPS_OFFER_SHEETS,
  uamEpsOfferConnector,
  uamEpsOfferExtractionProfile,
} from "@ea/sources";
import type { Logger } from "./log.ts";
import { PilotBatchError } from "./pilot-batch-core.ts";

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "::1", "[::1]"]);
const CAPTURE_FILE_KEY_PATTERN = /^captures\/[0-9a-f]{64}$/;
const SHA256_HEX_PATTERN = /^[0-9a-f]{64}$/;
const SYNC_YEAR_RANGE_RE = /^(\d{4})-(\d{2})$/;
const SYNC_UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const ALLOWED_SHEETS_SET = new Set(UAM_EPS_OFFER_SHEETS);

export const EXPECTED_UAM_OFFER_EXTRACTOR_VERSION = `${EXTRACTOR_ENGINE_VERSION}+${uamEpsOfferExtractionProfile.profileId}@${uamEpsOfferExtractionProfile.version}`;

export const UAM_OFFER_SYNC_ALLOWED_KEYS = new Set([
  "connector",
  "academicYear",
  "sheetName",
  "institutionId",
  "expectedRowCount",
  "retryFailed",
  "retryUnavailable",
  "revalidateConditional",
]);

export const UAM_OFFER_HUMAN_CURATION_REMINDER =
  "Preparado únicamente para curación humana del equipo con 2FA; no crea convenios ni ofertas ni publica automáticamente.";

export class UamOfferSyncError extends PilotBatchError {
  override name = "UamOfferSyncError";
}

function failOfferSync(message: string): never {
  throw new UamOfferSyncError(message);
}

function defaultSleep(ms: number): Promise<void> {
  return delay(ms);
}

function normalizeHost(rawUrl: string): string {
  return new URL(rawUrl).host.toLowerCase();
}

function normalizeRegistrableDomain(rawUrl: string): string {
  return new URL(rawUrl).hostname.replace(/^www\./i, "").toLowerCase();
}

function normalizeErasmusCodeKey(raw: string | null | undefined): string {
  if (!raw) return "";
  return raw.trim().replace(/\s+/g, " ").toUpperCase();
}

const OFFER_PII_LEAK_CHECKS: readonly { name: string; pattern: RegExp }[] = [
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
];

export type UamOfferSourceSyncTarget = {
  connector: typeof UAM_EPS_OFFER_CONNECTOR_ID;
  academicYear: string;
  sheetName: string;
  institutionId?: string;
  expectedRowCount?: number;
  retryFailed: boolean;
  retryUnavailable: boolean;
  revalidateConditional: boolean;
};

export type OfferValidatedDatabaseEnv = {
  mode: "pruebas_or_remote" | "local_test";
  host: string;
  port: string;
  database: string;
  sslmode: string;
};

export type OfferResolvedInstitution = {
  id: string;
  code: string;
  name: string;
  website: string;
};

export type OfferSyncAction =
  | "enqueue_fetch"
  | "enqueue_extract"
  | "already_captured_and_extracted"
  | "already_attempted"
  | "blocked_by_policy";

export type OfferSyncOutcome =
  | "enqueued"
  | "duplicate"
  | "extract_enqueued"
  | "extract_duplicate"
  | "already_captured_and_extracted"
  | "already_attempted"
  | "blocked_by_policy";

export type SyncedUamOfferSourceTarget = {
  target: UamOfferSourceSyncTarget;
  dbEnv: OfferValidatedDatabaseEnv;
  institution: OfferResolvedInstitution;
  landingUrl: string;
  workbookUrl: string;
  discoveredTitle: string;
  sourceId: string | null;
  preexisting: boolean;
  action: OfferSyncAction;
  outcome: OfferSyncOutcome;
  fetchJobId: string | null;
  extractJobId: string | null;
  captureId: string | null;
  policyIssues: string[];
  cooldownWaitedBeforeMs: number;
};

export type OfferRowOpenExceptionCode =
  | "missing_partner_centre"
  | "unresolved_footnote_ref"
  | "destination_institution_not_registered"
  | "ambiguous_slots_value"
  | "ambiguous_months_value"
  | "ambiguous_full_year_only"
  | "no_undergraduate_slots"
  | "period_not_specified_by_months";

export type OfferRowRegistryMatch = {
  destinationInstitutionId: string | null;
  destinationInstitutionCode: string | null;
  destinationInstitutionName: string | null;
  existingAgreementCount: number;
  existingOfferCount: number;
};

export type OfferRowCurationItem = {
  sheetName: string;
  rowNumber: number;
  rangeLocator: string;
  country: string | null;
  erasmusCode: string;
  universityName: string;
  partnerCentre: string | null;
  iscedArea: string | null;
  undergraduateSlots: number | null;
  undergraduateSlotsRaw: string | null;
  masterSlots: number | null;
  masterSlotsRaw: string | null;
  monthsExact: string | null;
  monthsRaw: string | null;
  teachingLanguages: readonly string[];
  teachingLanguageRaw: string | null;
  languageCertificateRaw: string | null;
  fullYearOnly: boolean | null;
  fullYearOnlyRaw: string | null;
  observations: string | null;
  footnoteRefs: readonly string[];
  resolvedFootnotes: readonly {
    marker: string | null;
    text: string;
    cell: string;
  }[];
  unresolvedFootnoteRefs: readonly string[];
  fieldLocators: Readonly<Record<string, string>>;
  sourceUrl: string;
  rowCitation: string;
  registryMatch: OfferRowRegistryMatch;
  openExceptions: OfferRowOpenExceptionCode[];
  curationReadiness: "ready_for_human_curation" | "needs_human_clarification";
};

export type OfferPiiLeakFinding = {
  fragmentId: string;
  field: string;
  rule: string;
};

export type UamOfferVerificationManifest = {
  schemaVersion: 1;
  command: "verify";
  generatedAt: string;
  environment: OfferValidatedDatabaseEnv & { nodeVersion: string };
  scope: {
    policyId: "FU-11";
    connector: typeof UAM_EPS_OFFER_CONNECTOR_ID;
    extractorVersion: string;
    normalizerVersion: typeof UAM_EPS_OFFER_NORMALIZER_VERSION;
    minIntervalSeconds: typeof UAM_EPS_OFFER_MIN_INTERVAL_SECONDS;
    legalNoticeUrl: typeof UAM_EPS_OFFER_LEGAL_NOTICE_URL;
    institution: OfferResolvedInstitution;
    academicYear: string;
    sheetName: string;
    landingUrl: string;
    workbookUrl: string;
    expectedRowCount: number | null;
  };
  source: {
    sourceId: string | null;
    registered: boolean;
    policyOk: boolean;
    policyIssues: string[];
    attemptCount: number;
    observedHttp304Count: number;
    observedAr13UnchangedCount: number;
    minAttemptGapMs: number | null;
    lastAttempt: {
      id: string;
      attemptedAt: string;
      outcome: string;
      httpStatus: number | null;
      errorCode: string | null;
      durationMs: number;
      captureId: string | null;
    } | null;
    captureCount: number;
  };
  capture: {
    captureId: string;
    status: string;
    capturedAt: string;
    httpStatus: number | null;
    lastModified: string | null;
    etag: string | null;
    fileKey: string | null;
    fileSha256: string | null;
    normalizedTextSha256: string | null;
    normalizerVersion: string | null;
    originalPurged: boolean;
    originalAvailableInStore: boolean;
  } | null;
  extraction: {
    extractionId: string;
    extractorVersion: string;
    profileId: string;
    extractedAt: string;
    fragmentCount: number;
    piiRemovedCount: number;
    piiBreakdown: Record<string, number>;
    piiLeakCount: number;
    piiLeaks: OfferPiiLeakFinding[];
  } | null;
  review: {
    latestDecision: "pending" | "in_review" | "published" | "rejected";
    inReviewQueue: boolean;
    decidedAt: string | null;
    sourcesUrlPath: "/equipo/fuentes";
    reviewUrlPath: string | null;
    institutionsUrlPath: "/equipo/instituciones";
  };
  registryContext: {
    originInstitutionId: string;
    originCentreCount: number;
    originDegreeCount: number;
    programmeCount: number;
    matchingCallCount: number;
    originAgreementCount: number;
    originOfferCount: number;
  };
  workbook: {
    parsedFromStoredBytes: boolean;
    academicYearsDetected: readonly string[];
    strippedPiiMetadataCount: number;
    sheetTitleBanner: string | null;
    sheetAcademicYear: string | null;
    sheetAcademicYearRaw: string | null;
    sheetAcademicYearLocator: string | null;
    headerRowNumber: number | null;
    rowCount: number;
    expectedRowCountMatches: boolean | null;
    footnoteCount: number;
    footnotes: readonly {
      marker: string | null;
      text: string;
      cell: string;
    }[];
    unresolvedFootnoteWarnings: readonly OfferSheetWarning[];
    otherBlockingWarnings: readonly OfferSheetWarning[];
  } | null;
  curation: {
    totalRows: number;
    readyForHumanCurationCount: number;
    needsHumanClarificationCount: number;
    rowsWithMissingPartnerCentre: string[];
    rowsWithUnresolvedFootnote: string[];
    rowsMatchedToRegisteredInstitution: string[];
    rows: OfferRowCurationItem[];
  };
  checks: {
    policyOk: boolean;
    captureOk: boolean;
    extractionOk: boolean;
    piiCleanOk: boolean;
    reviewQueueOk: boolean;
    workbookYearOk: boolean;
    expectedRowCountOk: boolean;
    noUnrecognizedRowsOk: boolean;
  };
  readyForTeamCuration: boolean;
  blockingReasons: string[];
  humanCurationReminder: string;
};

export type UamOfferSyncDependencies = {
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  fetchFn?: typeof fetch;
  rateLimiter?: HostRateLimiter;
  robotsCache?: RobotsCache;
  files?: FileStore;
  log?: Logger;
  allowLocalTest?: boolean;
  allowPrivateAddresses?: boolean;
  landingUrl?: string;
};

/**
 * Strictly parses one `uam-eps-offer-xlsx` (`FU-11`) entry from
 * `SOURCE_SYNC_TARGETS`. Rejects unknown keys, arbitrary URLs/hosts,
 * non-allowlisted sheets, invalid academic years, and invalid UUIDs.
 */
export function parseUamOfferSyncTarget(
  obj: Record<string, unknown>,
): UamOfferSourceSyncTarget {
  for (const key of Object.keys(obj)) {
    if (!UAM_OFFER_SYNC_ALLOWED_KEYS.has(key)) {
      failOfferSync(`Unsupported key "${key}" in SOURCE_SYNC_TARGETS`);
    }
  }
  if (obj.connector !== UAM_EPS_OFFER_CONNECTOR_ID) {
    failOfferSync(
      `Unsupported connector for UAM offer target (expected ${UAM_EPS_OFFER_CONNECTOR_ID})`,
    );
  }

  const rawYear =
    typeof obj.academicYear === "string" ? obj.academicYear.trim() : "";
  const range = SYNC_YEAR_RANGE_RE.exec(rawYear);
  if (!range?.[1] || !range[2]) {
    failOfferSync(
      "Invalid academicYear in SOURCE_SYNC_TARGETS for uam-eps-offer-xlsx (expected YYYY-YY)",
    );
  }
  const start = Number.parseInt(range[1], 10);
  const end = Number.parseInt(range[2], 10);
  if (start < 2000 || start > 2100 || (start + 1) % 100 !== end) {
    failOfferSync(
      "Invalid academicYear in SOURCE_SYNC_TARGETS for uam-eps-offer-xlsx",
    );
  }

  const sheetName =
    obj.sheetName === undefined
      ? "GCID"
      : typeof obj.sheetName === "string"
        ? obj.sheetName.trim().toUpperCase()
        : "";
  if (!ALLOWED_SHEETS_SET.has(sheetName)) {
    failOfferSync(
      `Unsupported sheetName "${sheetName}" for uam-eps-offer-xlsx (allowed: ${UAM_EPS_OFFER_SHEETS.join(", ")})`,
    );
  }

  let institutionId: string | undefined;
  if (obj.institutionId !== undefined) {
    if (
      typeof obj.institutionId !== "string" ||
      !SYNC_UUID_RE.test(obj.institutionId.trim())
    ) {
      failOfferSync(
        "institutionId in SOURCE_SYNC_TARGETS must be a valid UUID",
      );
    }
    institutionId = obj.institutionId.trim().toLowerCase();
  }

  let expectedRowCount: number | undefined;
  if (obj.expectedRowCount !== undefined) {
    if (
      typeof obj.expectedRowCount !== "number" ||
      !Number.isInteger(obj.expectedRowCount) ||
      obj.expectedRowCount < 1 ||
      obj.expectedRowCount > 500
    ) {
      failOfferSync(
        "expectedRowCount in SOURCE_SYNC_TARGETS must be an integer 1..500",
      );
    }
    expectedRowCount = obj.expectedRowCount;
  }

  const retryFailed =
    obj.retryFailed === undefined ? true : Boolean(obj.retryFailed);
  const retryUnavailable =
    obj.retryUnavailable === undefined ? false : Boolean(obj.retryUnavailable);
  if (retryUnavailable && !retryFailed) {
    failOfferSync(
      "retryUnavailable requires retryFailed in SOURCE_SYNC_TARGETS",
    );
  }

  const revalidateConditional =
    obj.revalidateConditional === undefined
      ? true
      : Boolean(obj.revalidateConditional);

  return {
    connector: UAM_EPS_OFFER_CONNECTOR_ID,
    academicYear: rawYear,
    sheetName,
    institutionId,
    expectedRowCount,
    retryFailed,
    retryUnavailable,
    revalidateConditional,
  };
}

/**
 * Validates `DATABASE_URL` strictly for least-privilege runtime access
 * (`ea_app`) and mandatory TLS (`sslmode=verify-full`) on non-loopback hosts.
 */
export function validateOfferSyncDatabaseUrl(
  rawUrl: string | undefined,
  allowLocalTest: boolean,
): OfferValidatedDatabaseEnv {
  if (!rawUrl) failOfferSync("DATABASE_URL is required");
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    failOfferSync("DATABASE_URL is not a valid URL");
  }
  if (parsed.protocol !== "postgresql:" && parsed.protocol !== "postgres:") {
    failOfferSync("DATABASE_URL must use postgresql:// or postgres://");
  }
  if (parsed.username !== "ea_app") {
    failOfferSync("DATABASE_URL must connect exclusively with the ea_app role");
  }
  if (!parsed.password) {
    failOfferSync("DATABASE_URL must include the ea_app password");
  }

  const host = parsed.hostname.toLowerCase();
  const database = parsed.pathname.replace(/^\/+/, "");
  const sslmode = parsed.searchParams.get("sslmode") ?? "none";
  if (!database) {
    failOfferSync("DATABASE_URL must specify a database name");
  }

  const isLoopback = LOOPBACK_HOSTS.has(host);
  if (allowLocalTest) {
    if (!isLoopback) {
      failOfferSync(
        "allowLocalTest is only permitted against a loopback database",
      );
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
    failOfferSync(
      "Remote PostgreSQL connections require sslmode=verify-full (AR-14)",
    );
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
 * Resolves the existing UAM institution strictly from `institutions.institution`
 * without ever creating or mutating institutional records.
 */
export async function resolveUamOfferInstitution(
  explicitId?: string,
): Promise<OfferResolvedInstitution> {
  const expectedDomain = normalizeRegistrableDomain(
    UAM_EPS_OFFER_LEGAL_NOTICE_URL,
  );
  if (explicitId) {
    const [found] = await listInstitutionsByIds([explicitId]);
    if (!found) {
      failOfferSync(
        "Specified institutionId does not exist in this environment",
      );
    }
    if (
      !found.website ||
      normalizeRegistrableDomain(found.website) !== expectedDomain
    ) {
      failOfferSync(
        `Specified institution website does not match ${expectedDomain}`,
      );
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
    failOfferSync(
      `No institution matching ${expectedDomain} exists in this environment`,
    );
  }
  if (matches.length > 1) {
    failOfferSync(
      `Multiple institutions match ${expectedDomain}; specify institutionId explicitly`,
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

export function checkUamOfferSourcePolicy(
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
  if (!sourceRow) return { ok: false, issues: ["source_missing"] };
  if (sourceRow.institutionId !== institutionId) {
    issues.push("institution_mismatch");
  }
  if (sourceRow.kind !== "index") {
    issues.push("kind_mismatch");
  }
  if (sourceRow.connector !== UAM_EPS_OFFER_CONNECTOR_ID) {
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
  if (sourceRow.minIntervalSeconds < UAM_EPS_OFFER_MIN_INTERVAL_SECONDS) {
    issues.push(
      `min_interval_below_floor_${sourceRow.minIntervalSeconds}_lt_${UAM_EPS_OFFER_MIN_INTERVAL_SECONDS}`,
    );
  }
  if (sourceRow.legalNoticeUrl !== UAM_EPS_OFFER_LEGAL_NOTICE_URL) {
    issues.push("legal_notice_url_mismatch");
  }
  return { ok: issues.length === 0, issues };
}

export function detectOfferFragmentPiiLeaks(
  fragments: readonly { id: string; field: string; text: string }[],
): OfferPiiLeakFinding[] {
  const findings: OfferPiiLeakFinding[] = [];
  for (const frag of fragments) {
    for (const check of OFFER_PII_LEAK_CHECKS) {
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

function computeOfferHostCooldownMs(
  summaries: readonly {
    source: { url: string; minIntervalSeconds: number };
    lastAttempt: { attemptedAt: Date | null } | null;
  }[],
  targetHost: string,
  nowMs: number,
): number {
  const normalizedHost = targetHost.toLowerCase();
  let effectiveMinSeconds: number = UAM_EPS_OFFER_MIN_INTERVAL_SECONDS;
  let latestMs: number | null = null;
  for (const row of summaries) {
    let rowHost: string;
    try {
      rowHost = normalizeHost(row.source.url);
    } catch {
      continue;
    }
    if (rowHost !== normalizedHost) continue;
    if (row.source.minIntervalSeconds > effectiveMinSeconds) {
      effectiveMinSeconds = row.source.minIntervalSeconds;
    }
    const at = row.lastAttempt?.attemptedAt;
    if (at instanceof Date) {
      const ms = at.getTime();
      if (latestMs === null || ms > latestMs) latestMs = ms;
    }
  }
  if (latestMs === null) return 0;
  return Math.max(0, latestMs + effectiveMinSeconds * 1000 - nowMs);
}

/**
 * Discovers the UAM EPS offer XLSX for `target.academicYear` from the approved
 * Spanish EPS landing page (`FU-11`), canonically registers the source under
 * `ea_app`, and idempotently enqueues `sources.fetch` (or `sources.extract` if
 * a capture exists without extraction). Never creates agreements/offers or
 * records human review decisions.
 */
export async function syncUamEpsOfferTarget(
  target: UamOfferSourceSyncTarget,
  deps: UamOfferSyncDependencies = {},
): Promise<SyncedUamOfferSourceTarget> {
  const allowLocalTest = deps.allowLocalTest ?? false;
  const dbEnv = validateOfferSyncDatabaseUrl(
    process.env.DATABASE_URL,
    allowLocalTest,
  );
  const now = deps.now ?? (() => Date.now());
  const sleep = deps.sleep ?? defaultSleep;
  const allowPrivateAddresses = deps.allowPrivateAddresses ?? allowLocalTest;

  const landingUrl = deps.landingUrl ?? UAM_EPS_OFFER_LANDING_URL;
  if (deps.landingUrl !== undefined) {
    if (!allowLocalTest) {
      failOfferSync("Custom landingUrl requires allowLocalTest");
    }
    const parsedLanding = new URL(landingUrl);
    if (!LOOPBACK_HOSTS.has(parsedLanding.hostname.toLowerCase())) {
      failOfferSync("Custom landingUrl must point to a loopback address");
    }
  }

  const institution = await resolveUamOfferInstitution(target.institutionId);

  const summariesBefore = await listSourceSummaries();
  const cooldownWaitedBeforeMs = computeOfferHostCooldownMs(
    summariesBefore,
    normalizeHost(landingUrl),
    now(),
  );
  if (cooldownWaitedBeforeMs > 0) {
    await sleep(cooldownWaitedBeforeMs);
  }

  const discovered = await discoverUamEpsOfferWorkbook({
    landingUrl,
    academicYear: target.academicYear,
    rateLimiter: deps.rateLimiter,
    robotsCache: deps.robotsCache,
    now,
    sleep,
    fetchFn: deps.fetchFn,
    allowPrivateAddresses,
    minIntervalSeconds: UAM_EPS_OFFER_MIN_INTERVAL_SECONDS,
  });

  if (discovered.outcome !== "ok") {
    failOfferSync(
      `FU-11 landing discovery failed with outcome "${discovered.outcome}" (${discovered.errorCode})`,
    );
  }
  if (discovered.status !== "matched" || !discovered.selected) {
    failOfferSync(
      `FU-11 landing page did not publish an unambiguous ${target.academicYear} offer XLSX (status=${discovered.status})`,
    );
  }
  if (
    discovered.selected.hasYearConflict ||
    normalizeAcademicYear(discovered.selected.academicYear ?? "") !==
      target.academicYear
  ) {
    failOfferSync(
      `FU-11 discovered workbook year "${discovered.selected.academicYear ?? "none"}" does not match requested ${target.academicYear}`,
    );
  }

  const workbookUrl = discovered.selected.url;
  const summaries = await listSourceSummaries();
  let existingSummary = summaries.find((row) => row.source.url === workbookUrl);
  let sourceRecord = existingSummary?.source ?? null;
  let preexisting = Boolean(sourceRecord);

  if (!sourceRecord) {
    try {
      sourceRecord = await registerSource({
        institutionId: institution.id,
        url: workbookUrl,
        kind: "index",
        connector: UAM_EPS_OFFER_CONNECTOR_ID,
        minIntervalSeconds: UAM_EPS_OFFER_MIN_INTERVAL_SECONDS,
        legalNoticeUrl: UAM_EPS_OFFER_LEGAL_NOTICE_URL,
        allowPrivateAddresses,
      });
      preexisting = false;
    } catch (error) {
      const code =
        error instanceof Error &&
        error.cause &&
        typeof error.cause === "object" &&
        "code" in error.cause
          ? (error.cause as { code?: unknown }).code
          : undefined;
      if (code !== "23505") throw error;
      const refreshed = await listSourceSummaries();
      existingSummary = refreshed.find((row) => row.source.url === workbookUrl);
      sourceRecord = existingSummary?.source ?? null;
      preexisting = true;
    }
  }

  const policy = checkUamOfferSourcePolicy(sourceRecord, institution.id);
  if (!sourceRecord || !policy.ok) {
    const result: SyncedUamOfferSourceTarget = {
      target,
      dbEnv,
      institution,
      landingUrl: discovered.landingUrl,
      workbookUrl,
      discoveredTitle: discovered.selected.title,
      sourceId: sourceRecord?.id ?? null,
      preexisting,
      action: "blocked_by_policy",
      outcome: "blocked_by_policy",
      fetchJobId: null,
      extractJobId: null,
      captureId: null,
      policyIssues: policy.issues,
      cooldownWaitedBeforeMs,
    };
    deps.log?.("info", "sources.uam_offer.sync_planned", {
      connector: target.connector,
      academicYear: target.academicYear,
      sheetName: target.sheetName,
      institutionId: institution.id,
      sourceId: result.sourceId,
      action: result.action,
      outcome: result.outcome,
      policyIssues: policy.issues.join("|") || null,
    });
    return result;
  }

  const captures = await listCapturesForSource(sourceRecord.id);
  const latestDownloaded =
    captures.find((cap) => cap.status === "downloaded") ?? null;
  const latestExtraction = latestDownloaded
    ? await getLatestExtractionForCapture(latestDownloaded.id)
    : null;
  const hasCurrentExtraction = Boolean(
    latestExtraction &&
      latestExtraction.extractorVersion ===
        EXPECTED_UAM_OFFER_EXTRACTOR_VERSION &&
      latestExtraction.profileId === uamEpsOfferExtractionProfile.profileId,
  );

  let action: OfferSyncAction;
  let outcome: OfferSyncOutcome;
  let fetchJobId: string | null = null;
  let extractJobId: string | null = null;

  if (latestDownloaded && !hasCurrentExtraction) {
    action = "enqueue_extract";
    const queued = await enqueue(sourceExtractJob, {
      captureId: latestDownloaded.id,
    });
    if (queued.enqueued) {
      outcome = "extract_enqueued";
      extractJobId = queued.jobId;
    } else {
      outcome = "extract_duplicate";
    }
  } else {
    const lastAttemptOutcome = existingSummary?.lastAttempt?.outcome ?? null;
    const isTransientFailure =
      lastAttemptOutcome === "failed" ||
      lastAttemptOutcome === "retryable_error";
    const isUnavailable = lastAttemptOutcome === "unavailable";

    const shouldEnqueueFetch = !latestDownloaded
      ? lastAttemptOutcome === null ||
        (isTransientFailure && target.retryFailed) ||
        (isUnavailable && target.retryUnavailable)
      : target.revalidateConditional;

    if (shouldEnqueueFetch) {
      action = "enqueue_fetch";
      const queued = await enqueue(sourceFetchJob, {
        sourceId: sourceRecord.id,
      });
      if (queued.enqueued) {
        outcome = "enqueued";
        fetchJobId = queued.jobId;
      } else {
        outcome = "duplicate";
      }
    } else if (latestDownloaded && hasCurrentExtraction) {
      action = "already_captured_and_extracted";
      outcome = "already_captured_and_extracted";
    } else {
      action = "already_attempted";
      outcome = "already_attempted";
    }
  }

  const result: SyncedUamOfferSourceTarget = {
    target,
    dbEnv,
    institution,
    landingUrl: discovered.landingUrl,
    workbookUrl,
    discoveredTitle: discovered.selected.title,
    sourceId: sourceRecord.id,
    preexisting,
    action,
    outcome,
    fetchJobId,
    extractJobId,
    captureId: latestDownloaded?.id ?? null,
    policyIssues: [],
    cooldownWaitedBeforeMs,
  };

  deps.log?.("info", "sources.uam_offer.sync_planned", {
    connector: target.connector,
    academicYear: target.academicYear,
    sheetName: target.sheetName,
    institutionId: institution.id,
    sourceId: sourceRecord.id,
    preexisting,
    action,
    outcome,
    fetchJobId,
    extractJobId,
    captureId: result.captureId,
  });

  return result;
}

function buildRowCitation(
  row: ParsedOfferRow,
  sheetAcademicYearRaw: string | null,
): string {
  const parts: string[] = [
    `${row.locator.range} (Convocatoria ${sheetAcademicYearRaw ?? "sin curso"})`,
    `${row.fieldLocators.erasmusCode ?? `${row.sheetName}!A${row.rowNumber}`}: ${row.erasmusCode}`,
    `${row.fieldLocators.universityName ?? `${row.sheetName}!B${row.rowNumber}`}: ${row.universityName}`,
  ];
  if (row.partnerCentre && row.fieldLocators.partnerCentre) {
    parts.push(`${row.fieldLocators.partnerCentre}: ${row.partnerCentre}`);
  }
  if (row.iscedArea && row.fieldLocators.iscedArea) {
    parts.push(`${row.fieldLocators.iscedArea}: ISCED ${row.iscedArea}`);
  }
  if (row.monthsRaw && row.fieldLocators.months) {
    parts.push(`${row.fieldLocators.months}: ${row.monthsRaw} meses`);
  }
  if (row.undergraduateSlotsRaw && row.fieldLocators.undergraduateSlots) {
    parts.push(
      `${row.fieldLocators.undergraduateSlots}: Grado ${row.undergraduateSlotsRaw}`,
    );
  }
  if (row.masterSlotsRaw && row.fieldLocators.masterSlots) {
    parts.push(
      `${row.fieldLocators.masterSlots}: Máster ${row.masterSlotsRaw}`,
    );
  }
  if (row.teachingLanguageRaw && row.fieldLocators.teachingLanguages) {
    parts.push(
      `${row.fieldLocators.teachingLanguages}: ${row.teachingLanguageRaw}`,
    );
  }
  if (row.languageCertificateRaw && row.fieldLocators.languageCertificate) {
    parts.push(
      `${row.fieldLocators.languageCertificate}: ${row.languageCertificateRaw}`,
    );
  }
  if (row.fullYearOnlyRaw && row.fieldLocators.fullYearOnly) {
    parts.push(
      `${row.fieldLocators.fullYearOnly}: Solo año completo ${row.fullYearOnlyRaw}`,
    );
  }
  if (row.observations && row.fieldLocators.observations) {
    parts.push(`${row.fieldLocators.observations}: ${row.observations}`);
  }
  for (const fn of row.resolvedFootnotes) {
    parts.push(`${fn.locator.cell} (${fn.marker ?? "nota"}): ${fn.text}`);
  }
  return parts.join(" · ");
}

/**
 * Pure mapping from a parsed FU-11 workbook sheet (`uamEpsOfferConnector.parseWorkbook`)
 * into per-row curation items with exact cell locators, literal citations,
 * read-only registry cross-checks, and explicit open exceptions.
 */
export function buildOfferCurationRows(input: {
  workbook: ParsedOfferWorkbook;
  sheetName: string;
  workbookUrl: string;
  registeredInstitutionsByErasmusCode: ReadonlyMap<
    string,
    { id: string; code: string; name: string }
  >;
  agreementsByDestInstitutionId: ReadonlyMap<string, number>;
  offersByDestInstitutionId: ReadonlyMap<string, number>;
}): OfferRowCurationItem[] {
  const sheet = input.workbook.sheets.find(
    (s) => s.sheetName.toUpperCase() === input.sheetName.toUpperCase(),
  );
  if (!sheet) return [];

  const warningsByRow = new Map<number, OfferSheetWarning[]>();
  for (const warning of sheet.warnings) {
    if (warning.rowNumber === null) continue;
    const list = warningsByRow.get(warning.rowNumber) ?? [];
    list.push(warning);
    warningsByRow.set(warning.rowNumber, list);
  }

  return sheet.rows.map((row) => {
    const rowWarnings = warningsByRow.get(row.rowNumber) ?? [];
    const unresolvedRefs = row.footnoteRefs.filter(
      (ref) =>
        !row.resolvedFootnotes.some(
          (fn) => (fn.marker ?? "").toLowerCase() === ref.toLowerCase(),
        ),
    );

    const codeKey = normalizeErasmusCodeKey(row.erasmusCode);
    const matchedInst =
      input.registeredInstitutionsByErasmusCode.get(codeKey) ?? null;
    const registryMatch: OfferRowRegistryMatch = {
      destinationInstitutionId: matchedInst?.id ?? null,
      destinationInstitutionCode: matchedInst?.code ?? null,
      destinationInstitutionName: matchedInst?.name ?? null,
      existingAgreementCount: matchedInst
        ? (input.agreementsByDestInstitutionId.get(matchedInst.id) ?? 0)
        : 0,
      existingOfferCount: matchedInst
        ? (input.offersByDestInstitutionId.get(matchedInst.id) ?? 0)
        : 0,
    };

    const openExceptions: OfferRowOpenExceptionCode[] = [];
    if (!row.partnerCentre) {
      openExceptions.push("missing_partner_centre");
    }
    if (unresolvedRefs.length > 0) {
      openExceptions.push("unresolved_footnote_ref");
    }
    if (!matchedInst) {
      openExceptions.push("destination_institution_not_registered");
    }
    if (rowWarnings.some((w) => w.code === "ambiguous_slots_value")) {
      openExceptions.push("ambiguous_slots_value");
    }
    if (rowWarnings.some((w) => w.code === "ambiguous_months_value")) {
      openExceptions.push("ambiguous_months_value");
    }
    if (rowWarnings.some((w) => w.code === "ambiguous_full_year_only")) {
      openExceptions.push("ambiguous_full_year_only");
    }
    if (row.undergraduateSlots === null || row.undergraduateSlots <= 0) {
      openExceptions.push("no_undergraduate_slots");
    }
    if (row.monthsExact !== null && row.fullYearOnly !== true) {
      openExceptions.push("period_not_specified_by_months");
    }

    const hasClarificationBlocker = openExceptions.some(
      (code) =>
        code === "missing_partner_centre" ||
        code === "unresolved_footnote_ref" ||
        code === "ambiguous_slots_value" ||
        code === "ambiguous_months_value" ||
        code === "ambiguous_full_year_only" ||
        code === "no_undergraduate_slots",
    );

    return {
      sheetName: row.sheetName,
      rowNumber: row.rowNumber,
      rangeLocator: row.locator.range,
      country: row.country,
      erasmusCode: row.erasmusCode,
      universityName: row.universityName,
      partnerCentre: row.partnerCentre,
      iscedArea: row.iscedArea,
      undergraduateSlots: row.undergraduateSlots,
      undergraduateSlotsRaw: row.undergraduateSlotsRaw,
      masterSlots: row.masterSlots,
      masterSlotsRaw: row.masterSlotsRaw,
      monthsExact: row.monthsExact,
      monthsRaw: row.monthsRaw,
      teachingLanguages: row.teachingLanguages,
      teachingLanguageRaw: row.teachingLanguageRaw,
      languageCertificateRaw: row.languageCertificateRaw,
      fullYearOnly: row.fullYearOnly,
      fullYearOnlyRaw: row.fullYearOnlyRaw,
      observations: row.observations,
      footnoteRefs: row.footnoteRefs,
      resolvedFootnotes: row.resolvedFootnotes.map((fn) => ({
        marker: fn.marker,
        text: fn.text,
        cell: fn.locator.cell,
      })),
      unresolvedFootnoteRefs: unresolvedRefs,
      fieldLocators: row.fieldLocators,
      sourceUrl: input.workbookUrl,
      rowCitation: buildRowCitation(row, sheet.academicYearRaw),
      registryMatch,
      openExceptions,
      curationReadiness: hasClarificationBlocker
        ? "needs_human_clarification"
        : "ready_for_human_curation",
    };
  });
}

/**
 * Verifies a synced `uam-eps-offer-xlsx` (`FU-11`) target strictly against
 * PostgreSQL (`listReviewQueue`, `sources.*`, read-only `institutions.*`) and
 * `@ea/files` (zero extra HTTP traffic) and emits PII-free structured logs for
 * Azure Log Analytics.
 */
export async function verifyUamEpsOfferTarget(
  synced: SyncedUamOfferSourceTarget,
  deps: {
    now?: () => number;
    log?: Logger;
    files?: FileStore;
  } = {},
): Promise<UamOfferVerificationManifest> {
  const now = deps.now ?? (() => Date.now());
  const { target, dbEnv, institution } = synced;

  const [
    summaries,
    reviewQueue,
    allInstitutions,
    allCentres,
    allDegrees,
    allProgrammes,
    originCalls,
    originAgreements,
    originOffers,
  ] = await Promise.all([
    listSourceSummaries(),
    listReviewQueue(),
    listEntries("institution"),
    listEntries("centre"),
    listEntries("degree"),
    listProgrammes(),
    listCalls({ institutionId: institution.id }),
    listAgreements({ originInstitutionId: institution.id }),
    listOffers({ originInstitutionId: institution.id }),
  ]);

  const summary =
    (synced.sourceId
      ? summaries.find((s) => s.source.id === synced.sourceId)
      : undefined) ??
    summaries.find((s) => s.source.url === synced.workbookUrl) ??
    null;

  const sourceRow = summary?.source ?? null;
  const policy = checkUamOfferSourcePolicy(sourceRow, institution.id);

  const [attempts, captures] = sourceRow
    ? await Promise.all([
        listFetchAttemptsForSource(sourceRow.id),
        listCapturesForSource(sourceRow.id),
      ])
    : [[], []];

  const sortedAttemptsAsc = [...attempts].sort(
    (a, b) => a.attemptedAt.getTime() - b.attemptedAt.getTime(),
  );
  let minAttemptGapMs: number | null = null;
  for (let i = 1; i < sortedAttemptsAsc.length; i++) {
    const prev = sortedAttemptsAsc[i - 1];
    const curr = sortedAttemptsAsc[i];
    if (!prev || !curr) continue;
    const gap = curr.attemptedAt.getTime() - prev.attemptedAt.getTime();
    if (minAttemptGapMs === null || gap < minAttemptGapMs) {
      minAttemptGapMs = gap;
    }
  }
  const latestAttempt = attempts[0] ?? null;
  const observedHttp304Count = attempts.filter(
    (a) => a.outcome === "not_modified" || a.httpStatus === 304,
  ).length;
  const observedAr13UnchangedCount = attempts.filter(
    (a) => a.outcome === "unchanged",
  ).length;

  const latestDownloaded =
    captures.find((c) => c.status === "downloaded") ?? null;

  if (synced.fetchJobId) {
    await getJobInfo(sourceFetchJob, synced.fetchJobId).catch(() => null);
  }

  let captureBlock: UamOfferVerificationManifest["capture"] = null;
  let extractionBlock: UamOfferVerificationManifest["extraction"] = null;
  let reviewBlock: UamOfferVerificationManifest["review"] = {
    latestDecision: "pending",
    inReviewQueue: false,
    decidedAt: null,
    sourcesUrlPath: "/equipo/fuentes",
    reviewUrlPath: null,
    institutionsUrlPath: "/equipo/instituciones",
  };

  let parsedWorkbook: ParsedOfferWorkbook | null = null;

  if (latestDownloaded) {
    const [purge, extraction, latestReview] = await Promise.all([
      getCapturePurge(latestDownloaded.id),
      getLatestExtractionForCapture(latestDownloaded.id),
      getLatestCaptureReview(latestDownloaded.id),
    ]);

    const originalResult = await readReviewOriginal(
      latestDownloaded.id,
      deps.files,
    ).catch(() => "unavailable" as const);
    const originalAvailableInStore = originalResult instanceof Uint8Array;
    if (originalAvailableInStore) {
      try {
        parsedWorkbook = uamEpsOfferConnector.parseWorkbook(originalResult, {
          expectedAcademicYear: target.academicYear,
          allowedSheets: [target.sheetName],
        });
      } catch {
        parsedWorkbook = null;
      }
    }

    captureBlock = {
      captureId: latestDownloaded.id,
      status: latestDownloaded.status,
      capturedAt: latestDownloaded.capturedAt.toISOString(),
      httpStatus: latestDownloaded.httpStatus,
      lastModified: latestDownloaded.lastModified,
      etag: latestDownloaded.etag,
      fileKey: latestDownloaded.fileKey,
      fileSha256: latestDownloaded.fileSha256,
      normalizedTextSha256: latestDownloaded.normalizedTextSha256,
      normalizerVersion: latestDownloaded.normalizerVersion,
      originalPurged: Boolean(purge),
      originalAvailableInStore,
    };

    if (extraction) {
      const fragments = await listFragmentsForExtraction(extraction.id);
      const piiLeaks = detectOfferFragmentPiiLeaks(fragments);
      extractionBlock = {
        extractionId: extraction.id,
        extractorVersion: extraction.extractorVersion,
        profileId: extraction.profileId,
        extractedAt: extraction.extractedAt.toISOString(),
        fragmentCount: fragments.length,
        piiRemovedCount: extraction.piiRemovedCount,
        piiBreakdown: { ...extraction.piiBreakdown },
        piiLeakCount: piiLeaks.length,
        piiLeaks,
      };
    }

    const inQueue = reviewQueue.some((q) => q.id === latestDownloaded.id);
    reviewBlock = {
      latestDecision: latestReview?.decision ?? "pending",
      inReviewQueue: inQueue,
      decidedAt: latestReview?.decidedAt.toISOString() ?? null,
      sourcesUrlPath: "/equipo/fuentes",
      reviewUrlPath: `/equipo/revision?captura=${latestDownloaded.id}#selected-capture`,
      institutionsUrlPath: "/equipo/instituciones",
    };
  }

  const institutionsByErasmus = new Map<
    string,
    { id: string; code: string; name: string }
  >();
  for (const inst of allInstitutions) {
    const key = normalizeErasmusCodeKey(inst.erasmusCode);
    if (key && !institutionsByErasmus.has(key)) {
      institutionsByErasmus.set(key, {
        id: inst.id,
        code: inst.code ?? "",
        name: inst.name ?? "",
      });
    }
  }
  const agreementsByDest = new Map<string, number>();
  for (const ag of originAgreements) {
    agreementsByDest.set(
      ag.destinationInstitutionId,
      (agreementsByDest.get(ag.destinationInstitutionId) ?? 0) + 1,
    );
  }
  const offersByDest = new Map<string, number>();
  for (const off of originOffers) {
    if (off.academicYear !== target.academicYear) continue;
    offersByDest.set(
      off.destinationInstitutionId,
      (offersByDest.get(off.destinationInstitutionId) ?? 0) + 1,
    );
  }

  let workbookBlock: UamOfferVerificationManifest["workbook"] = null;
  let curationRows: OfferRowCurationItem[] = [];

  if (parsedWorkbook) {
    const sheet =
      parsedWorkbook.sheets.find(
        (s) => s.sheetName.toUpperCase() === target.sheetName.toUpperCase(),
      ) ?? null;

    curationRows = buildOfferCurationRows({
      workbook: parsedWorkbook,
      sheetName: target.sheetName,
      workbookUrl: synced.workbookUrl,
      registeredInstitutionsByErasmusCode: institutionsByErasmus,
      agreementsByDestInstitutionId: agreementsByDest,
      offersByDestInstitutionId: offersByDest,
    });

    const sheetWarnings = sheet?.warnings ?? [];
    const unresolvedFootnoteWarnings = sheetWarnings.filter(
      (w) => w.code === "unresolved_footnote_ref",
    );
    const otherBlockingWarnings = sheetWarnings.filter(
      (w) =>
        w.code === "missing_header_row" ||
        w.code === "unexpected_header" ||
        w.code === "academic_year_missing" ||
        w.code === "academic_year_mismatch" ||
        w.code === "unrecognized_row" ||
        w.code === "no_offer_rows",
    );

    workbookBlock = {
      parsedFromStoredBytes: true,
      academicYearsDetected: parsedWorkbook.academicYearsDetected,
      strippedPiiMetadataCount:
        parsedWorkbook.strippedPiiMetadataEntries.length,
      sheetTitleBanner: sheet?.titleBanner ?? null,
      sheetAcademicYear: sheet?.academicYear ?? null,
      sheetAcademicYearRaw: sheet?.academicYearRaw ?? null,
      sheetAcademicYearLocator: sheet?.academicYearLocator ?? null,
      headerRowNumber: sheet?.headerRowNumber ?? null,
      rowCount: sheet?.rows.length ?? 0,
      expectedRowCountMatches:
        target.expectedRowCount === undefined
          ? null
          : (sheet?.rows.length ?? 0) === target.expectedRowCount,
      footnoteCount: sheet?.footnotes.length ?? 0,
      footnotes: (sheet?.footnotes ?? []).map((fn) => ({
        marker: fn.marker,
        text: fn.text,
        cell: fn.locator.cell,
      })),
      unresolvedFootnoteWarnings,
      otherBlockingWarnings,
    };
  }

  const captureOk = Boolean(
    captureBlock &&
      captureBlock.status === "downloaded" &&
      captureBlock.fileKey &&
      CAPTURE_FILE_KEY_PATTERN.test(captureBlock.fileKey) &&
      captureBlock.fileSha256 &&
      SHA256_HEX_PATTERN.test(captureBlock.fileSha256) &&
      captureBlock.normalizedTextSha256 &&
      SHA256_HEX_PATTERN.test(captureBlock.normalizedTextSha256) &&
      captureBlock.normalizerVersion === UAM_EPS_OFFER_NORMALIZER_VERSION,
  );
  const extractionOk = Boolean(
    extractionBlock &&
      extractionBlock.extractorVersion ===
        EXPECTED_UAM_OFFER_EXTRACTOR_VERSION &&
      extractionBlock.profileId === uamEpsOfferExtractionProfile.profileId &&
      extractionBlock.fragmentCount > 0,
  );
  const piiCleanOk = Boolean(
    extractionBlock && extractionBlock.piiLeakCount === 0,
  );
  const isReviewed =
    reviewBlock.latestDecision === "published" ||
    reviewBlock.latestDecision === "rejected";
  const reviewQueueOk = isReviewed || reviewBlock.inReviewQueue;
  const workbookYearOk = workbookBlock
    ? workbookBlock.sheetAcademicYear === target.academicYear
    : false;
  const expectedRowCountOk = workbookBlock
    ? workbookBlock.expectedRowCountMatches !== false
    : false;
  const noUnrecognizedRowsOk = workbookBlock
    ? workbookBlock.otherBlockingWarnings.length === 0
    : false;

  const blockingReasons: string[] = [];
  if (!policy.ok) blockingReasons.push(`policy:${policy.issues.join(",")}`);
  if (!captureOk) blockingReasons.push("capture_missing_or_incomplete");
  if (!extractionOk) blockingReasons.push("extraction_missing_or_outdated");
  if (!piiCleanOk) blockingReasons.push("pii_leak_detected");
  if (!reviewQueueOk) blockingReasons.push("not_in_review_queue");
  if (!workbookBlock) {
    blockingReasons.push("workbook_bytes_unavailable_for_row_parse");
  } else {
    if (!workbookYearOk)
      blockingReasons.push("workbook_academic_year_mismatch");
    if (!expectedRowCountOk) blockingReasons.push("row_count_mismatch");
    if (!noUnrecognizedRowsOk) {
      blockingReasons.push("workbook_structural_warnings");
    }
  }

  const readyForTeamCuration = blockingReasons.length === 0;

  const rowsWithMissingPartnerCentre = curationRows
    .filter((r) => r.openExceptions.includes("missing_partner_centre"))
    .map((r) => `${r.erasmusCode} (${r.sheetName}!C${r.rowNumber})`);
  const rowsWithUnresolvedFootnote = curationRows
    .filter((r) => r.openExceptions.includes("unresolved_footnote_ref"))
    .map(
      (r) =>
        `${r.erasmusCode} (${r.fieldLocators.languageCertificate ?? r.rangeLocator}: ${r.unresolvedFootnoteRefs.join(",")})`,
    );
  const rowsMatchedToRegisteredInstitution = curationRows
    .filter((r) => r.registryMatch.destinationInstitutionId !== null)
    .map((r) => r.erasmusCode);

  const manifest: UamOfferVerificationManifest = {
    schemaVersion: 1,
    command: "verify",
    generatedAt: new Date(now()).toISOString(),
    environment: { ...dbEnv, nodeVersion: process.versions.node },
    scope: {
      policyId: "FU-11",
      connector: UAM_EPS_OFFER_CONNECTOR_ID,
      extractorVersion: EXPECTED_UAM_OFFER_EXTRACTOR_VERSION,
      normalizerVersion: UAM_EPS_OFFER_NORMALIZER_VERSION,
      minIntervalSeconds: UAM_EPS_OFFER_MIN_INTERVAL_SECONDS,
      legalNoticeUrl: UAM_EPS_OFFER_LEGAL_NOTICE_URL,
      institution,
      academicYear: target.academicYear,
      sheetName: target.sheetName,
      landingUrl: synced.landingUrl,
      workbookUrl: synced.workbookUrl,
      expectedRowCount: target.expectedRowCount ?? null,
    },
    source: {
      sourceId: sourceRow?.id ?? null,
      registered: Boolean(sourceRow),
      policyOk: policy.ok,
      policyIssues: policy.issues,
      attemptCount: attempts.length,
      observedHttp304Count,
      observedAr13UnchangedCount,
      minAttemptGapMs,
      lastAttempt: latestAttempt
        ? {
            id: latestAttempt.id,
            attemptedAt: latestAttempt.attemptedAt.toISOString(),
            outcome: latestAttempt.outcome,
            httpStatus: latestAttempt.httpStatus,
            errorCode: latestAttempt.errorCode,
            durationMs: latestAttempt.durationMs,
            captureId: latestAttempt.captureId,
          }
        : null,
      captureCount: captures.length,
    },
    capture: captureBlock,
    extraction: extractionBlock,
    review: reviewBlock,
    registryContext: {
      originInstitutionId: institution.id,
      originCentreCount: allCentres.filter(
        (c) => c.institutionId === institution.id,
      ).length,
      originDegreeCount: allDegrees.filter(
        (d) => d.institutionId === institution.id,
      ).length,
      programmeCount: allProgrammes.length,
      matchingCallCount: originCalls.filter(
        (c) => c.academicYear === target.academicYear,
      ).length,
      originAgreementCount: originAgreements.length,
      originOfferCount: originOffers.filter(
        (o) => o.academicYear === target.academicYear,
      ).length,
    },
    workbook: workbookBlock,
    curation: {
      totalRows: curationRows.length,
      readyForHumanCurationCount: curationRows.filter(
        (r) => r.curationReadiness === "ready_for_human_curation",
      ).length,
      needsHumanClarificationCount: curationRows.filter(
        (r) => r.curationReadiness === "needs_human_clarification",
      ).length,
      rowsWithMissingPartnerCentre,
      rowsWithUnresolvedFootnote,
      rowsMatchedToRegisteredInstitution,
      rows: curationRows,
    },
    checks: {
      policyOk: policy.ok,
      captureOk,
      extractionOk,
      piiCleanOk,
      reviewQueueOk,
      workbookYearOk,
      expectedRowCountOk,
      noUnrecognizedRowsOk,
    },
    readyForTeamCuration,
    blockingReasons,
    humanCurationReminder: UAM_OFFER_HUMAN_CURATION_REMINDER,
  };

  deps.log?.("info", "sources.uam_offer.verified", {
    connector: target.connector,
    academicYear: target.academicYear,
    sheetName: target.sheetName,
    institutionId: institution.id,
    sourceId: manifest.source.sourceId,
    captureId: manifest.capture?.captureId ?? null,
    extractionId: manifest.extraction?.extractionId ?? null,
    captureCount: manifest.source.captureCount,
    attemptCount: manifest.source.attemptCount,
    observedHttp304Count,
    observedAr13UnchangedCount,
    fragmentCount: manifest.extraction?.fragmentCount ?? 0,
    piiRemovedCount: manifest.extraction?.piiRemovedCount ?? 0,
    piiLeakCount: manifest.extraction?.piiLeakCount ?? 0,
    inReviewQueue: manifest.review.inReviewQueue,
    latestDecision: manifest.review.latestDecision,
    rowCount: manifest.curation.totalRows,
    expectedRowCount: target.expectedRowCount ?? null,
    readyRows: manifest.curation.readyForHumanCurationCount,
    clarificationRows: manifest.curation.needsHumanClarificationCount,
    unresolvedFootnoteCount:
      manifest.curation.rowsWithUnresolvedFootnote.length,
    missingPartnerCentreCount:
      manifest.curation.rowsWithMissingPartnerCentre.length,
    readyForTeamCuration,
    blockingReasons:
      blockingReasons.length > 0 ? blockingReasons.join("|") : null,
  });

  for (const row of curationRows) {
    deps.log?.("info", "sources.uam_offer.row", {
      sheetName: row.sheetName,
      rowNumber: row.rowNumber,
      erasmusCode: row.erasmusCode,
      iscedArea: row.iscedArea,
      undergraduateSlots: row.undergraduateSlots,
      masterSlots: row.masterSlots,
      monthsExact: row.monthsExact,
      fullYearOnly: row.fullYearOnly,
      hasPartnerCentre: row.partnerCentre !== null,
      matchedDestinationInstitutionId:
        row.registryMatch.destinationInstitutionId,
      curationReadiness: row.curationReadiness,
      openExceptions:
        row.openExceptions.length > 0 ? row.openExceptions.join("|") : null,
    });
  }

  return manifest;
}

/**
 * Renders a PII-free operational Markdown dossier in Spanish ready for team
 * human curation of the UAM EPS offer workbook (`FU-11`). Intended for private
 * operational artefacts outside Git (PR-11).
 */
export function renderUamOfferCurationDossierMarkdown(
  manifest: UamOfferVerificationManifest,
): string {
  const lines: string[] = [
    `# Expediente operativo de curación · Oferta UAM EPS ${manifest.scope.sheetName} (${manifest.scope.academicYear})`,
    "",
    `- **Generado:** ${manifest.generatedAt}`,
    `- **Entorno:** \`${manifest.environment.mode}\` (\`${manifest.environment.host}:${manifest.environment.port}/${manifest.environment.database}\`, \`sslmode=${manifest.environment.sslmode}\`)`,
    `- **Fuente aprobada:** \`${manifest.scope.policyId}\` · conector \`${manifest.scope.connector}\` · normalizador \`${manifest.scope.normalizerVersion}\` · extractor \`${manifest.scope.extractorVersion}\``,
    `- **Portada EPS:** ${manifest.scope.landingUrl}`,
    `- **XLSX descubierto:** ${manifest.scope.workbookUrl}`,
    `- **Institución de origen:** ${manifest.scope.institution.name} (\`${manifest.scope.institution.id}\`)`,
    `- **Aviso:** ${manifest.humanCurationReminder}`,
    "",
    "## 1. Estado por etapa y enlaces de equipo",
    "",
    `- **Registro y política:** \`sourceId=${manifest.source.sourceId ?? "ausente"}\` · política=${manifest.checks.policyOk ? "OK" : `BLOQUEADA (${manifest.source.policyIssues.join(", ")})`} · intentos=${manifest.source.attemptCount} · HTTP 304=${manifest.source.observedHttp304Count} · AR-13 sin cambios=${manifest.source.observedAr13UnchangedCount}`,
    `- **Captura:** \`captureId=${manifest.capture?.captureId ?? "ausente"}\` · capturas=${manifest.source.captureCount} · \`Last-Modified=${manifest.capture?.lastModified ?? "n/d"}\` · original en almacén=${manifest.capture?.originalAvailableInStore ? "sí" : "no"} · purgado=${manifest.capture?.originalPurged ? "sí" : "no"}`,
    `- **Extracción y PII:** \`extractionId=${manifest.extraction?.extractionId ?? "ausente"}\` · fragmentos=${manifest.extraction?.fragmentCount ?? 0} · eliminaciones PII/metadatos=${manifest.extraction?.piiRemovedCount ?? 0} · fugas detectadas=${manifest.extraction?.piiLeakCount ?? 0}`,
    `- **Cola de revisión:** en cola=${manifest.review.inReviewQueue ? "sí" : "no"} · decisión=\`${manifest.review.latestDecision}\``,
    `- **Enlaces de back-office (requieren sesión de equipo con 2FA):**`,
    `  - Fuentes: \`${manifest.review.sourcesUrlPath}\``,
    `  - Revisión de captura: \`${manifest.review.reviewUrlPath ?? "/equipo/revision"}\``,
    `  - Instituciones: \`${manifest.review.institutionsUrlPath}\``,
    `- **Estado de preparación:** ${manifest.readyForTeamCuration ? "LISTA PARA CURACIÓN HUMANA" : `PENDIENTE (${manifest.blockingReasons.join(", ")})`}`,
    "",
    "## 2. Separación de fechas y cursos (convocatoria vs movilidad)",
    "",
    "- **Curso de movilidad de la oferta (`academicYear`):** `" +
      manifest.scope.academicYear +
      "` (acreditado en `" +
      (manifest.workbook?.sheetAcademicYearLocator ?? "cabecera de hoja") +
      "` = `" +
      (manifest.workbook?.sheetAcademicYearRaw ?? "sin comprobar") +
      "`).",
    "- **Plazo de solicitud (`applicationOpensAt` / `applicationClosesAt`):** no consta en las filas de este XLSX. Curar por separado desde la convocatoria oficial enlazada en la portada EPS (" +
      manifest.scope.landingUrl +
      "), con vigencia y cita literal; mantener las fechas vacías hasta comprobarlas.",
    "- **Requisitos de cursos anteriores y periodo de actividades:** no se deducen del curso de movilidad ni de los meses de la oferta. Curar por separado desde la convocatoria y las bases oficiales, con cita literal para cada campo.",
    "- **Meses frente a semestre:** la columna E (`Meses`) no acredita por sí sola si una estancia es de primer semestre, segundo semestre o curso completo; solo la columna J (`Solo año completo`) o una observación literal en K acreditan restricción temporal.",
    "",
    `## 3. Filas de oferta ${manifest.scope.sheetName} (${manifest.curation.totalRows})`,
    "",
    "| Fila | Código Erasmus | Universidad | Centro (col C) | ISCED | Meses | Grado (F) | Máster (G) | Idioma (H) | Certificado (I) | Solo año (J) | Estado / Excepciones |",
    "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |",
  ];

  for (const row of manifest.curation.rows) {
    const centre = row.partnerCentre ?? "*(vacío)*";
    const undergrad =
      row.undergraduateSlots === null
        ? "*(vacío)*"
        : String(row.undergraduateSlots);
    const master =
      row.masterSlots === null ? "*(vacío)*" : String(row.masterSlots);
    const fullYear =
      row.fullYearOnly === null
        ? "*(vacío)*"
        : row.fullYearOnly
          ? `Sí (${row.fullYearOnlyRaw ?? "X"})`
          : `No (${row.fullYearOnlyRaw ?? "No"})`;
    const exc =
      row.openExceptions.length > 0 ? row.openExceptions.join(", ") : "ninguna";
    lines.push(
      `| \`${row.rangeLocator}\` | \`${row.erasmusCode}\` | ${row.universityName} | ${centre} | ${row.iscedArea ?? "*(vacío)*"} | ${row.monthsRaw ?? "*(vacío)*"} | ${undergrad} | ${master} | ${row.teachingLanguageRaw ?? "*(vacío)*"} | ${row.languageCertificateRaw ?? "*(vacío)*"} | ${fullYear} | \`${row.curationReadiness}\` (${exc}) |`,
    );
  }

  lines.push(
    "",
    "## 4. Excepciones abiertas que requieren decisión o evidencia humana",
    "",
    `- **Notas con asterisco sin resolver:** ${manifest.curation.rowsWithUnresolvedFootnote.length > 0 ? manifest.curation.rowsWithUnresolvedFootnote.join("; ") : "ninguna"}`,
    `- **Filas sin centro del convenio en col C:** ${manifest.curation.rowsWithMissingPartnerCentre.length > 0 ? manifest.curation.rowsWithMissingPartnerCentre.join("; ") : "ninguna"}`,
    `- **Destinos coincidentes por código Erasmus exacto en BD actual:** ${manifest.curation.rowsMatchedToRegisteredInstitution.length > 0 ? manifest.curation.rowsMatchedToRegisteredInstitution.join(", ") : "ninguno todavía"}`,
    "",
  );

  return `${lines.join("\n")}\n`;
}
