/**
 * Minimum number of distinct students required before a
 * `(institutionId, degreeId, academicYear)` group can be published in the
 * university value indicators report (I2-13, D17).
 *
 * This is a hard privacy floor: callers can raise the threshold, never lower it
 * below 5.
 */
export const MIN_VALUE_INDICATORS_GROUP_SIZE = 5 as const;

export const MAX_VALUE_INDICATORS_GROUP_SIZE = 10_000 as const;

/**
 * Thrown when report options violate validation rules or attempt to lower
 * `minGroupSize` below `MIN_VALUE_INDICATORS_GROUP_SIZE`.
 */
export class InvalidValueIndicatorsOptionsError extends Error {
  override name = "InvalidValueIndicatorsOptionsError";
}

export type ValueIndicatorsReportOptions = {
  /** Optional filter for one academic year (`AAAA-AA` with consecutive years). */
  academicYear?: string | null;
  /**
   * Minimum distinct students required to publish a group.
   * Defaults to `MIN_VALUE_INDICATORS_GROUP_SIZE` (5); values below 5 are rejected.
   */
  minGroupSize?: number | null;
  /** Optional fixed timestamp for deterministic tests. */
  generatedAt?: Date;
};

export type ResolvedValueIndicatorsOptions = {
  academicYear: string | null;
  minGroupSize: number;
  generatedAt: Date;
};

/** Minimal, PII-free projection of a student's academic context row. */
export type ValueIndicatorContextRow = {
  userId: string;
  institutionId: string;
  degreeId: string;
  academicYear: string | null;
};

/** Minimal projection of a proposal draft row (never includes title, blocks or doubt text). */
export type ValueIndicatorDraftRow = {
  id: string;
  userId: string;
  originInstitutionId: string;
  destinationInstitutionId: string;
  academicYear: string | null;
  createdAt: Date;
};

/** Minimal state of one doubt inside a proposal version snapshot (never includes free text). */
export type ValueIndicatorDoubtState = {
  id: string;
  resolved: boolean;
};

/** Minimal projection of a saved proposal version row (never includes titles, blocks or quotes). */
export type ValueIndicatorVersionRow = {
  userId: string;
  draftId: string | null;
  originInstitutionId: string;
  destinationInstitutionId: string;
  versionNumber: number;
  academicYear: string | null;
  doubts: readonly ValueIndicatorDoubtState[];
  createdAt: Date;
};

export type ValueIndicatorsAggregationInput = {
  contexts: readonly ValueIndicatorContextRow[];
  drafts: readonly ValueIndicatorDraftRow[];
  versions: readonly ValueIndicatorVersionRow[];
};

/**
 * Aggregated elapsed time (in hours, deterministically rounded to 2 decimals)
 * from the original draft creation to the first saved proposal version.
 *
 * Proposals whose original draft was deleted (so only immutable versions remain)
 * are counted in `omittedWithoutDraftCount` and omitted from the duration sample
 * without failing.
 */
export type DraftToFirstVersionHoursStats = {
  sampleCount: number;
  omittedWithoutDraftCount: number;
  medianHours: number | null;
  p90Hours: number | null;
  meanHours: number | null;
};

export type VersionsPerProposalStats = {
  proposalCount: number;
  totalVersions: number;
  mean: number;
  median: number;
  max: number;
};

export type DoubtsCountStats = {
  total: number;
  meanPerProposal: number;
};

export type DoubtsAllVersionsStats = {
  total: number;
  meanPerVersion: number;
};

export type DoubtsClosureStats = {
  /** Number of open doubts in each proposal's first version that are no longer open in its final version. */
  total: number;
  /** Fraction `total / openDoubtsFirstVersion.total` rounded to 2 decimals, or `null` when first versions had 0 open doubts. */
  closureRate: number | null;
};

/**
 * Per PLAN.md (I2-13), returned proposals with changes are only measured once
 * declared as an external fact or when coordination review exists in I5.
 */
export type ReturnedWithChangesIndicator = {
  status: "unavailable_until_external_fact_or_i5";
  count: null;
};

export type ValueIndicatorsGroup = {
  institutionId: string;
  degreeId: string;
  academicYear: string | null;
  /** Distinct students with at least one saved proposal version in this group (`>= minGroupSize`). */
  studentCount: number;
  proposalCount: number;
  draftToFirstVersionHours: DraftToFirstVersionHoursStats;
  versionsPerProposal: VersionsPerProposalStats;
  openDoubtsFirstVersion: DoubtsCountStats;
  openDoubtsFinalVersion: DoubtsCountStats;
  openDoubtsAcrossAllVersions: DoubtsAllVersionsStats;
  doubtsClosedBeforeFinal: DoubtsClosureStats;
  returnedWithChanges: ReturnedWithChangesIndicator;
};

export type ValueIndicatorsReport = {
  schemaVersion: 1;
  generatedAt: string;
  academicYearFilter: string | null;
  minGroupSize: number;
  publishedGroupsCount: number;
  suppressedGroupsCount: number;
  suppressedProposalsCount: number;
  /** Proposals without an active `student_context` matching their origin institution, omitted from degree grouping. */
  omittedWithoutContextProposalsCount: number;
  groups: ValueIndicatorsGroup[];
};
