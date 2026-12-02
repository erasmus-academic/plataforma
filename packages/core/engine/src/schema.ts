import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgSchema,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import {
  type AnalysisRuleVerdict,
  analysisBlockStatuses,
  analysisStatuses,
} from "./analysis-types.ts";

// Private to this module: never export from index.ts.
export const engine = pgSchema("engine");

/**
 * Academic destination analysis owned by a student (I2-06a).
 * No cross-schema foreign keys (ADR-014): `user_id`, `origin_institution_id`,
 * `destination_institution_id` and `context_id` are validated via owning module APIs.
 */
export const analysis = engine.table(
  "analysis",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: text("user_id").notNull(),
    originInstitutionId: uuid("origin_institution_id").notNull(),
    destinationInstitutionId: uuid("destination_institution_id").notNull(),
    contextId: uuid("context_id").notNull(),
    inputFingerprint: text("input_fingerprint").notNull(),
    status: text("status", { enum: analysisStatuses })
      .default("queued")
      .notNull(),
    isPartial: boolean("is_partial").default(false).notNull(),
    similarityModelVersion: text("similarity_model_version").notNull(),
    llmModelVersion: text("llm_model_version"),
    promptVersion: text("prompt_version"),
    ruleVerdicts: jsonb("rule_verdicts")
      .$type<AnalysisRuleVerdict[]>()
      .default(sql`'[]'::jsonb`)
      .notNull(),
    disclaimer: text("disclaimer").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    completedAt: timestamp("completed_at", { withTimezone: true }),
  },
  (table) => [
    check(
      "analysis_distinct_institutions",
      sql`${table.originInstitutionId} <> ${table.destinationInstitutionId}`,
    ),
    check(
      "analysis_fingerprint_format",
      sql`${table.inputFingerprint} ~ '^[0-9a-f]{64}$'`,
    ),
    check(
      "analysis_status_valid",
      sql`${table.status} IN ('queued', 'running', 'completed', 'failed', 'needs_review')`,
    ),
    check(
      "analysis_similarity_version_non_blank",
      sql`btrim(${table.similarityModelVersion}) <> ''`,
    ),
    check(
      "analysis_partial_coherence",
      sql`(${table.isPartial} = true
        AND ${table.llmModelVersion} IS NULL
        AND ${table.promptVersion} IS NULL)
      OR (${table.isPartial} = false
        AND (${table.status} <> 'completed'
          OR (${table.llmModelVersion} IS NOT NULL
            AND btrim(${table.llmModelVersion}) <> ''))
        AND (${table.promptVersion} IS NULL OR btrim(${table.promptVersion}) <> ''))`,
    ),
    check(
      "analysis_completed_at_coherence",
      sql`(${table.status} IN ('queued', 'running') AND ${table.completedAt} IS NULL)
      OR (${table.status} = 'completed' AND ${table.completedAt} IS NOT NULL)
      OR ${table.status} IN ('failed', 'needs_review')`,
    ),
    check(
      "analysis_disclaimer_non_blank",
      sql`btrim(${table.disclaimer}) <> ''`,
    ),
    index("analysis_user_created_idx").on(table.userId, table.createdAt),
    index("analysis_fingerprint_idx").on(
      table.inputFingerprint,
      table.status,
      table.isPartial,
    ),
    index("analysis_context_dest_idx").on(
      table.contextId,
      table.destinationInstitutionId,
    ),
  ],
);

/**
 * Disjoint N:M recommendation block inside an analysis (I2-06a).
 * Credits totals are stored as exact decimal strings (never float).
 */
export const analysisBlock = engine.table(
  "analysis_block",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    analysisId: uuid("analysis_id")
      .notNull()
      .references(() => analysis.id, { onDelete: "restrict" }),
    blockIndex: integer("block_index").notNull(),
    originCourseEditionIds: uuid("origin_course_edition_ids").array().notNull(),
    destinationCourseEditionIds: uuid("destination_course_edition_ids")
      .array()
      .notNull(),
    status: text("status", { enum: analysisBlockStatuses }).notNull(),
    originCreditsTotal: text("origin_credits_total").notNull(),
    destinationCreditsTotal: text("destination_credits_total").notNull(),
    creditsSystem: text("credits_system").notNull(),
    ruleVerdicts: jsonb("rule_verdicts")
      .$type<AnalysisRuleVerdict[]>()
      .default(sql`'[]'::jsonb`)
      .notNull(),
  },
  (table) => [
    unique("analysis_block_order_unique").on(
      table.analysisId,
      table.blockIndex,
    ),
    check("analysis_block_index_non_negative", sql`${table.blockIndex} >= 0`),
    check(
      "analysis_block_origin_non_empty",
      sql`cardinality(${table.originCourseEditionIds}) >= 1`,
    ),
    check(
      "analysis_block_destination_non_empty",
      sql`cardinality(${table.destinationCourseEditionIds}) >= 1`,
    ),
    check(
      "analysis_block_status_valid",
      sql`${table.status} IN ('recomendada', 'condicional', 'sin_evaluar')`,
    ),
    check(
      "analysis_block_origin_credits_format",
      sql`${table.originCreditsTotal} ~ '^(?:0|[1-9][0-9]*)(?:\\.[0-9]{1,18})?$'
        AND ${table.originCreditsTotal} !~ '^0(?:\\.0+)?$'`,
    ),
    check(
      "analysis_block_destination_credits_format",
      sql`${table.destinationCreditsTotal} ~ '^(?:0|[1-9][0-9]*)(?:\\.[0-9]{1,18})?$'
        AND ${table.destinationCreditsTotal} !~ '^0(?:\\.0+)?$'`,
    ),
    check(
      "analysis_block_credits_system_non_blank",
      sql`btrim(${table.creditsSystem}) <> ''`,
    ),
    index("analysis_block_analysis_idx").on(table.analysisId, table.blockIndex),
  ],
);

/**
 * Literally verified citation supporting a recommendation block (I2-06a).
 * `fragment_id` references a clean fragment in `sources.fragment` without a
 * cross-schema FK (ADR-014).
 */
export const analysisClaim = engine.table(
  "analysis_claim",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    blockId: uuid("block_id")
      .notNull()
      .references(() => analysisBlock.id, { onDelete: "restrict" }),
    fragmentId: uuid("fragment_id").notNull(),
    quotedText: text("quoted_text").notNull(),
    rationale: text("rationale").notNull(),
  },
  (table) => [
    check(
      "analysis_claim_quoted_text_non_blank",
      sql`btrim(${table.quotedText}) <> ''`,
    ),
    check(
      "analysis_claim_rationale_non_blank",
      sql`btrim(${table.rationale}) <> ''`,
    ),
    index("analysis_claim_block_idx").on(table.blockId),
  ],
);

/**
 * Open academic or normative doubts recorded on an analysis or a specific block
 * (I2-06a).
 */
export const analysisDoubt = engine.table(
  "analysis_doubt",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    analysisId: uuid("analysis_id")
      .notNull()
      .references(() => analysis.id, { onDelete: "restrict" }),
    blockId: uuid("block_id").references(() => analysisBlock.id, {
      onDelete: "restrict",
    }),
    code: text("code").notNull(),
    message: text("message").notNull(),
    sourceUrl: text("source_url"),
  },
  (table) => [
    check("analysis_doubt_code_non_blank", sql`btrim(${table.code}) <> ''`),
    check(
      "analysis_doubt_message_non_blank",
      sql`btrim(${table.message}) <> ''`,
    ),
    check(
      "analysis_doubt_source_url_http",
      sql`${table.sourceUrl} IS NULL OR ${table.sourceUrl} ~ '^https?://'`,
    ),
    index("analysis_doubt_analysis_idx").on(table.analysisId),
    index("analysis_doubt_block_idx").on(table.blockId),
  ],
);
