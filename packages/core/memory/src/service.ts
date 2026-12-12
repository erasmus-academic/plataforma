import { recordAuditEvent } from "@ea/audit";
import { type Db, type DbTransaction, getDb } from "@ea/db";
import { and, asc, desc, eq, inArray, notExists } from "drizzle-orm";
import { computeAnalysisFingerprint } from "./fingerprint.ts";
import {
  analysisDependency,
  analysisMemory,
  invalidationEvent,
} from "./schema.ts";
import {
  type AnalysisDependencyRecord,
  type AnalysisMemoryRecord,
  type DependencyKind,
  type FindReusableAnalysisResult,
  type InvalidationEventRecord,
  MemoryError,
  type RegisterAnalysisMemoryResult,
} from "./types.ts";
import {
  analysisIdSchema,
  type FindReusableAnalysisInput,
  findReusableAnalysisInput,
  type RegisterAnalysisMemoryInput,
  registerAnalysisMemoryInput,
} from "./validation.ts";

function pgErrorCode(error: unknown): string | null {
  if (
    error instanceof Error &&
    error.cause &&
    typeof error.cause === "object" &&
    "code" in error.cause &&
    typeof error.cause.code === "string"
  ) {
    return error.cause.code;
  }
  return null;
}

function sortedUnique(ids: readonly string[]): string[] {
  return [...new Set(ids)].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

function parseAnalysisId(analysisId: string): string {
  const parsed = analysisIdSchema.safeParse(analysisId);
  if (!parsed.success) {
    throw new MemoryError("invalid_input", "analysisId must be a valid UUID");
  }
  return parsed.data;
}

/**
 * Registers an immutable analysis memory entry together with all course-edition
 * and rule-version dependencies and an opaque audit event in a single
 * PostgreSQL transaction (I2-07).
 */
export async function registerAnalysisMemory(
  input: RegisterAnalysisMemoryInput,
  executor: Db | DbTransaction = getDb(),
): Promise<RegisterAnalysisMemoryResult> {
  const parsed = registerAnalysisMemoryInput.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: "invalid" };
  }

  const data = parsed.data;
  const inputFingerprint = computeAnalysisFingerprint({
    originInstitutionId: data.originInstitutionId,
    destinationInstitutionId: data.destinationInstitutionId,
    academicYear: data.academicYear,
    period: data.period,
    originCourseEditionIds: data.originCourseEditionIds,
    destinationCourseEditionIds: data.destinationCourseEditionIds,
    ruleVersionIds: data.ruleVersionIds,
    evaluationDigest: data.evaluationDigest,
    similarityModelVersion: data.similarityModelVersion,
    llmModelVersion: data.llmModelVersion,
    promptVersion: data.promptVersion,
    isPartial: data.isPartial,
  });

  const courseEditionDeps = sortedUnique([
    ...data.originCourseEditionIds,
    ...data.destinationCourseEditionIds,
  ]);
  const ruleDeps = sortedUnique(data.ruleVersionIds);
  const dependencySpecs: Array<{
    dependencyKind: DependencyKind;
    dependencyId: string;
  }> = [
    ...courseEditionDeps.map((dependencyId) => ({
      dependencyKind: "course_edition" as const,
      dependencyId,
    })),
    ...ruleDeps.map((dependencyId) => ({
      dependencyKind: "rule" as const,
      dependencyId,
    })),
  ];

  try {
    return await executor.transaction(async (tx) => {
      const [memoryRecord] = await tx
        .insert(analysisMemory)
        .values({
          analysisId: data.analysisId,
          inputFingerprint,
          isPartial: data.isPartial,
          similarityModelVersion: data.similarityModelVersion,
          llmModelVersion: data.llmModelVersion,
          promptVersion: data.promptVersion,
        })
        .returning();
      if (!memoryRecord) {
        throw new Error("analysis_memory insert returned no row");
      }

      const dependencies =
        dependencySpecs.length > 0
          ? await tx
              .insert(analysisDependency)
              .values(
                dependencySpecs.map((dep) => ({
                  analysisMemoryId: memoryRecord.id,
                  dependencyKind: dep.dependencyKind,
                  dependencyId: dep.dependencyId,
                })),
              )
              .returning()
          : [];

      await recordAuditEvent(
        {
          actorUserId: data.actorUserId,
          action: "memory.analysis_registered",
          subjectType: "analysis_memory",
          subjectId: memoryRecord.id,
          metadata: {
            analysisId: memoryRecord.analysisId,
            isPartial: memoryRecord.isPartial,
            dependencyCount: dependencies.length,
          },
        },
        tx,
      );

      return { ok: true, memory: memoryRecord, dependencies };
    });
  } catch (error) {
    const code = pgErrorCode(error);
    if (code === "23505") return { ok: false, error: "conflict" };
    if (code === "23514") return { ok: false, error: "invalid" };
    throw error;
  }
}

/**
 * Looks up a reusable analysis matching an exact input fingerprint (I2-07).
 *
 * - Only records in `review_status = 'current'` are eligible for reuse.
 * - Critical rule (AR-12): when `requireComplete` is `true` (default), a
 *   partial analysis (`is_partial = true`, base layer only) is NEVER returned
 *   as a complete analysis; if only a partial current record matches, this
 *   returns `{ reusable: false, analysis: null, reason: "partial_only" }`.
 * - When `requireComplete` is `false` (AI-off mode), only a `'current'`
 *   partial record matching the exact partial fingerprint can be reused.
 */
export async function findReusableAnalysis(
  input: FindReusableAnalysisInput,
  executor: Db | DbTransaction = getDb(),
): Promise<FindReusableAnalysisResult> {
  const parsed = findReusableAnalysisInput.safeParse(input);
  if (!parsed.success) {
    throw new MemoryError(
      "invalid_fingerprint",
      "Invalid fingerprint lookup input",
    );
  }

  const { fingerprint, requireComplete } = parsed.data;
  const candidates = await executor
    .select()
    .from(analysisMemory)
    .where(eq(analysisMemory.inputFingerprint, fingerprint))
    .orderBy(desc(analysisMemory.createdAt), desc(analysisMemory.id));

  if (requireComplete) {
    const currentComplete = candidates.find(
      (row) => row.reviewStatus === "current" && !row.isPartial,
    );
    if (currentComplete) {
      return { reusable: true, analysis: currentComplete, reason: null };
    }
    const currentPartial = candidates.find(
      (row) => row.reviewStatus === "current" && row.isPartial,
    );
    if (currentPartial) {
      return { reusable: false, analysis: null, reason: "partial_only" };
    }
    if (candidates.some((row) => row.reviewStatus === "needs_review")) {
      return { reusable: false, analysis: null, reason: "needs_review" };
    }
    return { reusable: false, analysis: null, reason: "not_found" };
  }

  const currentPartial = candidates.find(
    (row) => row.reviewStatus === "current" && row.isPartial,
  );
  if (currentPartial) {
    return { reusable: true, analysis: currentPartial, reason: null };
  }
  if (
    candidates.some(
      (row) => row.reviewStatus === "needs_review" && row.isPartial,
    )
  ) {
    return { reusable: false, analysis: null, reason: "needs_review" };
  }
  return { reusable: false, analysis: null, reason: "not_found" };
}

/**
 * Retrieves the memory record for a specific opaque analysis identifier, or
 * `null` if it has not been registered.
 */
export async function getAnalysisMemory(
  analysisId: string,
  executor: Db | DbTransaction = getDb(),
): Promise<AnalysisMemoryRecord | null> {
  const normalizedId = parseAnalysisId(analysisId);
  const [record] = await executor
    .select()
    .from(analysisMemory)
    .where(eq(analysisMemory.analysisId, normalizedId));
  return record ?? null;
}

/** Read the review mark and its history from the same statement snapshot. */
export async function getAnalysisReviewSnapshot(
  analysisId: string,
  executor: Db | DbTransaction = getDb(),
) {
  const rows = await executor
    .select({
      reviewStatus: analysisMemory.reviewStatus,
      markedForReviewAt: analysisMemory.markedForReviewAt,
      event: invalidationEvent,
    })
    .from(analysisMemory)
    .leftJoin(
      invalidationEvent,
      eq(invalidationEvent.analysisMemoryId, analysisMemory.id),
    )
    .where(eq(analysisMemory.analysisId, parseAnalysisId(analysisId)))
    .orderBy(asc(invalidationEvent.createdAt), asc(invalidationEvent.id));
  const first = rows[0];
  if (!first) return null;
  return {
    reviewStatus: first.reviewStatus,
    markedForReviewAt: first.markedForReviewAt,
    events: rows.flatMap(({ event }) => (event ? [event] : [])),
  };
}

/**
 * Lists all immutable version dependencies (course editions and institutional
 * rules) tracked for an analysis, ordered deterministically by kind and id.
 */
export async function listAnalysisDependencies(
  analysisId: string,
  executor: Db | DbTransaction = getDb(),
): Promise<AnalysisDependencyRecord[]> {
  const normalizedId = parseAnalysisId(analysisId);
  const rows = await executor
    .select({
      id: analysisDependency.id,
      analysisMemoryId: analysisDependency.analysisMemoryId,
      dependencyKind: analysisDependency.dependencyKind,
      dependencyId: analysisDependency.dependencyId,
      createdAt: analysisDependency.createdAt,
    })
    .from(analysisDependency)
    .innerJoin(
      analysisMemory,
      eq(analysisDependency.analysisMemoryId, analysisMemory.id),
    )
    .where(eq(analysisMemory.analysisId, normalizedId))
    .orderBy(
      asc(analysisDependency.dependencyKind),
      asc(analysisDependency.dependencyId),
    );
  return rows;
}

/** Rule dependencies with no recorded replacement, including partial results. */
export async function listUnreplacedRuleDependencies(
  analysisIds: readonly string[],
  executor: Db | DbTransaction = getDb(),
) {
  if (!analysisIds.length) return [];
  return executor
    .select({
      analysisId: analysisMemory.analysisId,
      ruleId: analysisDependency.dependencyId,
    })
    .from(analysisDependency)
    .innerJoin(
      analysisMemory,
      eq(analysisDependency.analysisMemoryId, analysisMemory.id),
    )
    .where(
      and(
        inArray(analysisMemory.analysisId, [
          ...new Set(analysisIds.map(parseAnalysisId)),
        ]),
        eq(analysisDependency.dependencyKind, "rule"),
        notExists(
          executor
            .select({ id: invalidationEvent.id })
            .from(invalidationEvent)
            .where(
              and(
                eq(
                  invalidationEvent.analysisMemoryId,
                  analysisDependency.analysisMemoryId,
                ),
                eq(invalidationEvent.triggerKind, "rule_version_published"),
                eq(
                  invalidationEvent.previousVersionId,
                  analysisDependency.dependencyId,
                ),
              ),
            ),
        ),
      ),
    )
    .orderBy(asc(analysisDependency.dependencyId), asc(analysisMemory.id));
}

/**
 * Lists the append-only invalidation events recorded for an analysis, ordered
 * chronologically.
 */
export async function listInvalidationEvents(
  analysisId: string,
  executor: Db | DbTransaction = getDb(),
): Promise<InvalidationEventRecord[]> {
  const normalizedId = parseAnalysisId(analysisId);
  const rows = await executor
    .select({
      id: invalidationEvent.id,
      analysisMemoryId: invalidationEvent.analysisMemoryId,
      triggerKind: invalidationEvent.triggerKind,
      previousVersionId: invalidationEvent.previousVersionId,
      newVersionId: invalidationEvent.newVersionId,
      createdAt: invalidationEvent.createdAt,
    })
    .from(invalidationEvent)
    .innerJoin(
      analysisMemory,
      eq(invalidationEvent.analysisMemoryId, analysisMemory.id),
    )
    .where(eq(analysisMemory.analysisId, normalizedId))
    .orderBy(asc(invalidationEvent.createdAt), asc(invalidationEvent.id));
  return rows;
}
