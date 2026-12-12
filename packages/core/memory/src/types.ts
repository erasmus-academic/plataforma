export const memoryPeriods = ["S1", "S2", "anual", "desconocido"] as const;
export type MemoryPeriod = (typeof memoryPeriods)[number];

export const reviewStatuses = ["current", "needs_review"] as const;
export type ReviewStatus = (typeof reviewStatuses)[number];

export const dependencyKinds = ["course_edition", "rule"] as const;
export type DependencyKind = (typeof dependencyKinds)[number];

export const invalidationTriggerKinds = [
  "course_edition_superseded",
  "rule_version_published",
] as const;
export type InvalidationTriggerKind = (typeof invalidationTriggerKinds)[number];

export const TRIGGER_TO_DEPENDENCY_KIND: Record<
  InvalidationTriggerKind,
  DependencyKind
> = {
  course_edition_superseded: "course_edition",
  rule_version_published: "rule",
};

export type CanonicalFingerprintPayload = {
  readonly schemaVersion: 1 | 2;
  readonly evaluationDigest?: string;
  readonly originInstitutionId: string;
  readonly destinationInstitutionId: string;
  readonly academicYear: string;
  readonly period: MemoryPeriod;
  readonly originCourseEditionIds: readonly string[];
  readonly destinationCourseEditionIds: readonly string[];
  readonly ruleVersionIds: readonly string[];
  readonly similarityModelVersion: string;
  readonly llmModelVersion: string | null;
  readonly promptVersion: string | null;
  readonly isPartial: boolean;
};

export type AnalysisMemoryRecord = {
  id: string;
  analysisId: string;
  inputFingerprint: string;
  isPartial: boolean;
  similarityModelVersion: string;
  llmModelVersion: string | null;
  promptVersion: string | null;
  reviewStatus: ReviewStatus;
  needsReviewReason: string | null;
  markedForReviewAt: Date | null;
  createdAt: Date;
};

export type AnalysisDependencyRecord = {
  id: string;
  analysisMemoryId: string;
  dependencyKind: DependencyKind;
  dependencyId: string;
  createdAt: Date;
};

export type InvalidationEventRecord = {
  id: string;
  analysisMemoryId: string;
  triggerKind: InvalidationTriggerKind;
  previousVersionId: string;
  newVersionId: string;
  createdAt: Date;
};

export type RegisterAnalysisMemoryResult =
  | {
      ok: true;
      memory: AnalysisMemoryRecord;
      dependencies: AnalysisDependencyRecord[];
    }
  | {
      ok: false;
      error: "invalid" | "conflict";
    };

export type ReuseMissReason = "not_found" | "partial_only" | "needs_review";

export type FindReusableAnalysisResult =
  | {
      reusable: true;
      analysis: AnalysisMemoryRecord;
      reason: null;
    }
  | {
      reusable: false;
      analysis: null;
      reason: ReuseMissReason;
    };

export type MarkAffectedAnalysesResult = {
  markedCount: number;
  affectedAnalysisIds: string[];
  affectedMemoryIds: string[];
};

export type MemoryErrorCode = "invalid_input" | "invalid_fingerprint";

export class MemoryError extends Error {
  readonly code: MemoryErrorCode;

  constructor(code: MemoryErrorCode, message?: string) {
    super(message ?? code);
    this.name = "MemoryError";
    this.code = code;
  }
}
