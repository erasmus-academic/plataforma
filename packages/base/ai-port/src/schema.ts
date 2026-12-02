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
import { aiOperations, aiRunStatuses } from "./types.ts";

// Private to this module: never export from index.ts.
export const aiPort = pgSchema("ai_port");

/**
 * Append-only execution and cost log for AI port invocations (I2-02a).
 * Protected against UPDATE, DELETE and TRUNCATE by the `ai_run_append_only`
 * PostgreSQL trigger. Never stores user texts, emails or full prompts.
 */
export const aiRun = aiPort.table(
  "ai_run",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    operation: text("operation", { enum: aiOperations }).notNull(),
    provider: text("provider").notNull(),
    model: text("model").notNull(),
    inputHash: text("input_hash").notNull(),
    cacheHit: boolean("cache_hit").notNull(),
    status: text("status", { enum: aiRunStatuses }).notNull(),
    inputTokens: integer("input_tokens").notNull(),
    outputTokens: integer("output_tokens").notNull(),
    costMicroEur: integer("cost_micro_eur").notNull(),
    durationMs: integer("duration_ms").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    check(
      "ai_run_operation_valid",
      sql`${table.operation} IN ('structured_generation', 'embeddings')`,
    ),
    check("ai_run_provider_non_blank", sql`btrim(${table.provider}) <> ''`),
    check("ai_run_model_non_blank", sql`btrim(${table.model}) <> ''`),
    check(
      "ai_run_input_hash_format",
      sql`${table.inputHash} ~ '^[0-9a-f]{64}$'`,
    ),
    check(
      "ai_run_status_valid",
      sql`${table.status} IN ('succeeded', 'failed', 'disabled', 'budget_exceeded')`,
    ),
    check("ai_run_input_tokens_non_negative", sql`${table.inputTokens} >= 0`),
    check("ai_run_output_tokens_non_negative", sql`${table.outputTokens} >= 0`),
    check(
      "ai_run_cost_micro_eur_non_negative",
      sql`${table.costMicroEur} >= 0`,
    ),
    check("ai_run_duration_ms_non_negative", sql`${table.durationMs} >= 0`),
    index("ai_run_created_at_idx").on(table.createdAt),
    index("ai_run_status_created_at_idx").on(table.status, table.createdAt),
    index("ai_run_operation_model_idx").on(
      table.operation,
      table.provider,
      table.model,
    ),
  ],
);

/**
 * Append-only response cache keyed by canonical SHA-256 input hash,
 * provider, model, operation and caller schema version (I2-02a).
 */
export const aiCache = aiPort.table(
  "ai_cache",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    operation: text("operation", { enum: aiOperations }).notNull(),
    provider: text("provider").notNull(),
    model: text("model").notNull(),
    schemaVersion: text("schema_version").notNull(),
    inputHash: text("input_hash").notNull(),
    responseJson: jsonb("response_json").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    unique("ai_cache_key_unique").on(
      table.operation,
      table.provider,
      table.model,
      table.schemaVersion,
      table.inputHash,
    ),
    check(
      "ai_cache_operation_valid",
      sql`${table.operation} IN ('structured_generation', 'embeddings')`,
    ),
    check("ai_cache_provider_non_blank", sql`btrim(${table.provider}) <> ''`),
    check("ai_cache_model_non_blank", sql`btrim(${table.model}) <> ''`),
    check(
      "ai_cache_schema_version_non_blank",
      sql`btrim(${table.schemaVersion}) <> ''`,
    ),
    check(
      "ai_cache_input_hash_format",
      sql`${table.inputHash} ~ '^[0-9a-f]{64}$'`,
    ),
  ],
);
