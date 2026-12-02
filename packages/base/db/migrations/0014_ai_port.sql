CREATE SCHEMA "ai_port";
--> statement-breakpoint
CREATE TABLE "ai_port"."ai_cache" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"operation" text NOT NULL,
	"provider" text NOT NULL,
	"model" text NOT NULL,
	"schema_version" text NOT NULL,
	"input_hash" text NOT NULL,
	"response_json" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ai_cache_key_unique" UNIQUE("operation","provider","model","schema_version","input_hash"),
	CONSTRAINT "ai_cache_operation_valid" CHECK ("ai_port"."ai_cache"."operation" IN ('structured_generation', 'embeddings')),
	CONSTRAINT "ai_cache_provider_non_blank" CHECK (btrim("ai_port"."ai_cache"."provider") <> ''),
	CONSTRAINT "ai_cache_model_non_blank" CHECK (btrim("ai_port"."ai_cache"."model") <> ''),
	CONSTRAINT "ai_cache_schema_version_non_blank" CHECK (btrim("ai_port"."ai_cache"."schema_version") <> ''),
	CONSTRAINT "ai_cache_input_hash_format" CHECK ("ai_port"."ai_cache"."input_hash" ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
CREATE TABLE "ai_port"."ai_run" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"operation" text NOT NULL,
	"provider" text NOT NULL,
	"model" text NOT NULL,
	"input_hash" text NOT NULL,
	"cache_hit" boolean NOT NULL,
	"status" text NOT NULL,
	"input_tokens" integer NOT NULL,
	"output_tokens" integer NOT NULL,
	"cost_micro_eur" integer NOT NULL,
	"duration_ms" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ai_run_operation_valid" CHECK ("ai_port"."ai_run"."operation" IN ('structured_generation', 'embeddings')),
	CONSTRAINT "ai_run_provider_non_blank" CHECK (btrim("ai_port"."ai_run"."provider") <> ''),
	CONSTRAINT "ai_run_model_non_blank" CHECK (btrim("ai_port"."ai_run"."model") <> ''),
	CONSTRAINT "ai_run_input_hash_format" CHECK ("ai_port"."ai_run"."input_hash" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "ai_run_status_valid" CHECK ("ai_port"."ai_run"."status" IN ('succeeded', 'failed', 'disabled', 'budget_exceeded')),
	CONSTRAINT "ai_run_input_tokens_non_negative" CHECK ("ai_port"."ai_run"."input_tokens" >= 0),
	CONSTRAINT "ai_run_output_tokens_non_negative" CHECK ("ai_port"."ai_run"."output_tokens" >= 0),
	CONSTRAINT "ai_run_cost_micro_eur_non_negative" CHECK ("ai_port"."ai_run"."cost_micro_eur" >= 0),
	CONSTRAINT "ai_run_duration_ms_non_negative" CHECK ("ai_port"."ai_run"."duration_ms" >= 0)
);
--> statement-breakpoint
CREATE INDEX "ai_run_created_at_idx" ON "ai_port"."ai_run" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "ai_run_status_created_at_idx" ON "ai_port"."ai_run" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "ai_run_operation_model_idx" ON "ai_port"."ai_run" USING btree ("operation","provider","model");
--> statement-breakpoint
-- Protect ai_port.ai_run at the database level against updates, deletes and
-- truncates, even for the schema owner (I2-02a).
CREATE FUNCTION "ai_port"."prevent_ai_run_mutation"()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
BEGIN
	RAISE EXCEPTION 'ai_port.ai_run is append-only (% is not allowed)', TG_OP
		USING ERRCODE = '42501';
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION "ai_port"."prevent_ai_run_mutation"() FROM PUBLIC;
--> statement-breakpoint
CREATE TRIGGER "ai_run_append_only"
BEFORE UPDATE OR DELETE OR TRUNCATE ON "ai_port"."ai_run"
FOR EACH STATEMENT
EXECUTE FUNCTION "ai_port"."prevent_ai_run_mutation"();
