import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  pgSchema,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import {
  dependencyKinds,
  invalidationTriggerKinds,
  reviewStatuses,
} from "./types.ts";

// Private to this module: never export from index.ts.
export const memory = pgSchema("memory");

/**
 * Memory record linking an opaque analysis identifier (no cross-schema FK,
 * ADR-014) to the canonical SHA-256 fingerprint of its inputs, model versions,
 * partial-mode flag (AR-12) and review lifecycle (I2-07).
 */
export const analysisMemory = memory.table(
  "analysis_memory",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    analysisId: uuid("analysis_id").notNull().unique(),
    inputFingerprint: text("input_fingerprint").notNull(),
    isPartial: boolean("is_partial").notNull(),
    similarityModelVersion: text("similarity_model_version").notNull(),
    llmModelVersion: text("llm_model_version"),
    promptVersion: text("prompt_version"),
    reviewStatus: text("review_status", { enum: reviewStatuses })
      .default("current")
      .notNull(),
    needsReviewReason: text("needs_review_reason"),
    markedForReviewAt: timestamp("marked_for_review_at", {
      withTimezone: true,
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    check(
      "analysis_memory_fingerprint_format",
      sql`${table.inputFingerprint} ~ '^[0-9a-f]{64}$'`,
    ),
    check(
      "analysis_memory_similarity_version_non_blank",
      sql`btrim(${table.similarityModelVersion}) <> ''`,
    ),
    check(
      "analysis_memory_partial_coherence",
      sql`(${table.isPartial} = false
        AND ${table.llmModelVersion} IS NOT NULL
        AND btrim(${table.llmModelVersion}) <> ''
        AND (${table.promptVersion} IS NULL OR btrim(${table.promptVersion}) <> ''))
      OR (${table.isPartial} = true
        AND ${table.llmModelVersion} IS NULL
        AND ${table.promptVersion} IS NULL)`,
    ),
    check(
      "analysis_memory_review_status",
      sql`${table.reviewStatus} IN ('current', 'needs_review')`,
    ),
    check(
      "analysis_memory_review_metadata_coherence",
      sql`(${table.reviewStatus} = 'current'
        AND ${table.needsReviewReason} IS NULL
        AND ${table.markedForReviewAt} IS NULL)
      OR (${table.reviewStatus} = 'needs_review'
        AND ${table.needsReviewReason} IS NOT NULL
        AND btrim(${table.needsReviewReason}) <> ''
        AND ${table.markedForReviewAt} IS NOT NULL)`,
    ),
    index("analysis_memory_lookup_idx").on(
      table.inputFingerprint,
      table.reviewStatus,
      table.isPartial,
    ),
    index("analysis_memory_review_status_idx").on(table.reviewStatus),
  ],
);

/**
 * Append-only index of which immutable source versions (course editions and
 * institutional rules) an analysis depends on (I2-07).
 */
export const analysisDependency = memory.table(
  "analysis_dependency",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    analysisMemoryId: uuid("analysis_memory_id")
      .notNull()
      .references(() => analysisMemory.id, { onDelete: "restrict" }),
    dependencyKind: text("dependency_kind", {
      enum: dependencyKinds,
    }).notNull(),
    dependencyId: uuid("dependency_id").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    unique("analysis_dependency_unique").on(
      table.analysisMemoryId,
      table.dependencyKind,
      table.dependencyId,
    ),
    check(
      "analysis_dependency_kind",
      sql`${table.dependencyKind} IN ('course_edition', 'rule')`,
    ),
    index("analysis_dependency_lookup_idx").on(
      table.dependencyKind,
      table.dependencyId,
    ),
  ],
);

/**
 * Append-only audit of version-change triggers that transitioned an analysis
 * memory record to `needs_review` (I2-07).
 */
export const invalidationEvent = memory.table(
  "invalidation_event",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    analysisMemoryId: uuid("analysis_memory_id")
      .notNull()
      .references(() => analysisMemory.id, { onDelete: "restrict" }),
    triggerKind: text("trigger_kind", {
      enum: invalidationTriggerKinds,
    }).notNull(),
    previousVersionId: uuid("previous_version_id").notNull(),
    newVersionId: uuid("new_version_id").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    check(
      "invalidation_event_trigger_kind",
      sql`${table.triggerKind} IN ('course_edition_superseded', 'rule_version_published')`,
    ),
    check(
      "invalidation_event_distinct_versions",
      sql`${table.previousVersionId} <> ${table.newVersionId}`,
    ),
    unique("invalidation_event_idempotency_unique").on(
      table.analysisMemoryId,
      table.triggerKind,
      table.previousVersionId,
      table.newVersionId,
    ),
    index("invalidation_event_memory_idx").on(table.analysisMemoryId),
  ],
);
