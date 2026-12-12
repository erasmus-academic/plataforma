import { recordAuditEvent } from "@ea/audit";
import { type Db, type DbTransaction, getDb } from "@ea/db";
import { and, asc, eq, inArray, notExists, sql } from "drizzle-orm";
import {
  analysisDependency,
  analysisMemory,
  invalidationEvent,
} from "./schema.ts";
import {
  type MarkAffectedAnalysesResult,
  MemoryError,
  TRIGGER_TO_DEPENDENCY_KIND,
} from "./types.ts";
import {
  type MarkAffectedAnalysesInput,
  markAffectedAnalysesInput,
} from "./validation.ts";

/**
 * Transitions all `'current'` analysis memory records that depend on
 * `previousVersionId` to `'needs_review'`, records an append-only
 * `memory.invalidation_event` per affected record, and appends one
 * `memory.analyses_marked_for_review` audit event — all atomically in a single
 * PostgreSQL transaction (I2-07).
 *
 * A later, distinct replacement still affects the relevant blocks of an
 * analysis awaiting review. Record it without changing the first mark.
 * The same predecessor/successor pair is idempotent.
 */
export async function markAffectedAnalysesForReview(
  input: MarkAffectedAnalysesInput,
  executor: Db | DbTransaction = getDb(),
  onlyAnalysisId?: string,
): Promise<MarkAffectedAnalysesResult> {
  const parsed = markAffectedAnalysesInput.safeParse(input);
  if (!parsed.success) {
    throw new MemoryError(
      "invalid_input",
      "Invalid analysis invalidation input",
    );
  }

  const data = parsed.data;
  const dependencyKind = TRIGGER_TO_DEPENDENCY_KIND[data.triggerKind];
  const reason = data.reason ?? data.triggerKind;

  return executor.transaction(async (tx) => {
    const lockKey = `memory.invalidation:${dependencyKind}:${data.previousVersionId}`;
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))`,
    );

    const affected = await tx
      .select({
        id: analysisMemory.id,
        analysisId: analysisMemory.analysisId,
      })
      .from(analysisMemory)
      .where(
        and(
          inArray(
            analysisMemory.id,
            tx
              .select({ id: analysisDependency.analysisMemoryId })
              .from(analysisDependency)
              .where(
                and(
                  eq(analysisDependency.dependencyKind, dependencyKind),
                  eq(analysisDependency.dependencyId, data.previousVersionId),
                ),
              ),
          ),
          onlyAnalysisId === undefined
            ? undefined
            : eq(analysisMemory.analysisId, onlyAnalysisId),
          notExists(
            tx
              .select({ id: invalidationEvent.id })
              .from(invalidationEvent)
              .where(
                and(
                  eq(invalidationEvent.analysisMemoryId, analysisMemory.id),
                  eq(invalidationEvent.triggerKind, data.triggerKind),
                  eq(
                    invalidationEvent.previousVersionId,
                    data.previousVersionId,
                  ),
                  eq(invalidationEvent.newVersionId, data.newVersionId),
                ),
              ),
          ),
        ),
      )
      .orderBy(asc(analysisMemory.id))
      .for("update");

    if (affected.length === 0) {
      return {
        markedCount: 0,
        affectedAnalysisIds: [],
        affectedMemoryIds: [],
      };
    }

    const memoryIds = affected.map((row) => row.id);
    const updated = await tx
      .update(analysisMemory)
      .set({
        reviewStatus: "needs_review",
        needsReviewReason: reason,
        markedForReviewAt: sql`clock_timestamp()`,
      })
      .where(
        and(
          inArray(analysisMemory.id, memoryIds),
          eq(analysisMemory.reviewStatus, "current"),
        ),
      )
      .returning({
        id: analysisMemory.id,
        analysisId: analysisMemory.analysisId,
      });

    updated.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

    await tx.insert(invalidationEvent).values(
      affected.map((row) => ({
        analysisMemoryId: row.id,
        triggerKind: data.triggerKind,
        previousVersionId: data.previousVersionId,
        newVersionId: data.newVersionId,
      })),
    );

    await recordAuditEvent(
      {
        actorUserId: data.actorUserId,
        action: updated.length
          ? "memory.analyses_marked_for_review"
          : "memory.dependency_change_recorded",
        subjectType: dependencyKind,
        subjectId: data.previousVersionId,
        metadata: {
          triggerKind: data.triggerKind,
          newVersionId: data.newVersionId,
          markedCount: updated.length,
          ...(affected.length !== updated.length
            ? { additionalChanges: affected.length - updated.length }
            : {}),
        },
      },
      tx,
    );

    return {
      markedCount: updated.length,
      affectedAnalysisIds: updated.map((row) => row.analysisId),
      affectedMemoryIds: updated.map((row) => row.id),
    };
  });
}

export type CourseEditionSupersededEvent = {
  previousEditionId: string;
  newEditionId: string;
  actorUserId?: string | null;
};

/**
 * Convenience wrapper for wiring `@ea/catalog` edition supersession into
 * `@ea/memory` inside the same database transaction without introducing a
 * reverse module dependency.
 */
export async function markCourseEditionSuperseded(
  event: CourseEditionSupersededEvent,
  executor: Db | DbTransaction = getDb(),
  onlyAnalysisId?: string,
): Promise<MarkAffectedAnalysesResult> {
  return markAffectedAnalysesForReview(
    {
      triggerKind: "course_edition_superseded",
      previousVersionId: event.previousEditionId,
      newVersionId: event.newEditionId,
      actorUserId: event.actorUserId ?? null,
    },
    executor,
    onlyAnalysisId,
  );
}

export type RuleVersionPublishedEvent = {
  previousRuleId: string;
  newRuleId: string;
  actorUserId?: string | null;
};

/**
 * Convenience wrapper for wiring `@ea/institutions` rule publication into
 * `@ea/memory` inside the same database transaction without introducing a
 * reverse module dependency.
 */
export async function markRuleVersionPublished(
  event: RuleVersionPublishedEvent,
  executor: Db | DbTransaction = getDb(),
  onlyAnalysisId?: string,
): Promise<MarkAffectedAnalysesResult> {
  return markAffectedAnalysesForReview(
    {
      triggerKind: "rule_version_published",
      previousVersionId: event.previousRuleId,
      newVersionId: event.newRuleId,
      actorUserId: event.actorUserId ?? null,
    },
    executor,
    onlyAnalysisId,
  );
}
