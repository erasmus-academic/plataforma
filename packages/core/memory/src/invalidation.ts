import { recordAuditEvent } from "@ea/audit";
import { type Db, type DbTransaction, getDb } from "@ea/db";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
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
 * Idempotent: calling this again for the same superseded version after
 * affected analyses have already transitioned to `'needs_review'` performs no
 * writes and returns `{ markedCount: 0, ... }`.
 */
export async function markAffectedAnalysesForReview(
  input: MarkAffectedAnalysesInput,
  executor: Db | DbTransaction = getDb(),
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
      .innerJoin(
        analysisDependency,
        eq(analysisDependency.analysisMemoryId, analysisMemory.id),
      )
      .where(
        and(
          eq(analysisDependency.dependencyKind, dependencyKind),
          eq(analysisDependency.dependencyId, data.previousVersionId),
          eq(analysisMemory.reviewStatus, "current"),
        ),
      )
      .orderBy(asc(analysisMemory.id));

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

    if (updated.length === 0) {
      return {
        markedCount: 0,
        affectedAnalysisIds: [],
        affectedMemoryIds: [],
      };
    }

    updated.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

    await tx.insert(invalidationEvent).values(
      updated.map((row) => ({
        analysisMemoryId: row.id,
        triggerKind: data.triggerKind,
        previousVersionId: data.previousVersionId,
        newVersionId: data.newVersionId,
      })),
    );

    await recordAuditEvent(
      {
        actorUserId: data.actorUserId,
        action: "memory.analyses_marked_for_review",
        subjectType: dependencyKind,
        subjectId: data.previousVersionId,
        metadata: {
          triggerKind: data.triggerKind,
          newVersionId: data.newVersionId,
          markedCount: updated.length,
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
): Promise<MarkAffectedAnalysesResult> {
  return markAffectedAnalysesForReview(
    {
      triggerKind: "course_edition_superseded",
      previousVersionId: event.previousEditionId,
      newVersionId: event.newEditionId,
      actorUserId: event.actorUserId ?? null,
    },
    executor,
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
): Promise<MarkAffectedAnalysesResult> {
  return markAffectedAnalysesForReview(
    {
      triggerKind: "rule_version_published",
      previousVersionId: event.previousRuleId,
      newVersionId: event.newRuleId,
      actorUserId: event.actorUserId ?? null,
    },
    executor,
  );
}
