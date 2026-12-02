CREATE SCHEMA "engine";
--> statement-breakpoint
CREATE TABLE "engine"."analysis" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"origin_institution_id" uuid NOT NULL,
	"destination_institution_id" uuid NOT NULL,
	"context_id" uuid NOT NULL,
	"input_fingerprint" text NOT NULL,
	"status" text DEFAULT 'queued' NOT NULL,
	"is_partial" boolean DEFAULT false NOT NULL,
	"similarity_model_version" text NOT NULL,
	"llm_model_version" text,
	"prompt_version" text,
	"rule_verdicts" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"disclaimer" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"completed_at" timestamp with time zone,
	CONSTRAINT "analysis_distinct_institutions" CHECK ("engine"."analysis"."origin_institution_id" <> "engine"."analysis"."destination_institution_id"),
	CONSTRAINT "analysis_fingerprint_format" CHECK ("engine"."analysis"."input_fingerprint" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "analysis_status_valid" CHECK ("engine"."analysis"."status" IN ('queued', 'running', 'completed', 'failed', 'needs_review')),
	CONSTRAINT "analysis_similarity_version_non_blank" CHECK (btrim("engine"."analysis"."similarity_model_version") <> ''),
	CONSTRAINT "analysis_partial_coherence" CHECK (("engine"."analysis"."is_partial" = true
        AND "engine"."analysis"."llm_model_version" IS NULL
        AND "engine"."analysis"."prompt_version" IS NULL)
      OR ("engine"."analysis"."is_partial" = false
        AND ("engine"."analysis"."status" <> 'completed'
          OR ("engine"."analysis"."llm_model_version" IS NOT NULL
            AND btrim("engine"."analysis"."llm_model_version") <> ''))
        AND ("engine"."analysis"."prompt_version" IS NULL OR btrim("engine"."analysis"."prompt_version") <> ''))),
	CONSTRAINT "analysis_completed_at_coherence" CHECK (("engine"."analysis"."status" IN ('queued', 'running') AND "engine"."analysis"."completed_at" IS NULL)
      OR ("engine"."analysis"."status" = 'completed' AND "engine"."analysis"."completed_at" IS NOT NULL)
      OR "engine"."analysis"."status" IN ('failed', 'needs_review')),
	CONSTRAINT "analysis_disclaimer_non_blank" CHECK (btrim("engine"."analysis"."disclaimer") <> '')
);
--> statement-breakpoint
CREATE TABLE "engine"."analysis_block" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"analysis_id" uuid NOT NULL,
	"block_index" integer NOT NULL,
	"origin_course_edition_ids" uuid[] NOT NULL,
	"destination_course_edition_ids" uuid[] NOT NULL,
	"status" text NOT NULL,
	"origin_credits_total" text NOT NULL,
	"destination_credits_total" text NOT NULL,
	"credits_system" text NOT NULL,
	"rule_verdicts" jsonb DEFAULT '[]'::jsonb NOT NULL,
	CONSTRAINT "analysis_block_order_unique" UNIQUE("analysis_id","block_index"),
	CONSTRAINT "analysis_block_index_non_negative" CHECK ("engine"."analysis_block"."block_index" >= 0),
	CONSTRAINT "analysis_block_origin_non_empty" CHECK (cardinality("engine"."analysis_block"."origin_course_edition_ids") >= 1),
	CONSTRAINT "analysis_block_destination_non_empty" CHECK (cardinality("engine"."analysis_block"."destination_course_edition_ids") >= 1),
	CONSTRAINT "analysis_block_status_valid" CHECK ("engine"."analysis_block"."status" IN ('recomendada', 'condicional', 'sin_evaluar')),
	CONSTRAINT "analysis_block_origin_credits_format" CHECK ("engine"."analysis_block"."origin_credits_total" ~ '^(?:0|[1-9][0-9]*)(?:\.[0-9]{1,18})?$'
        AND "engine"."analysis_block"."origin_credits_total" !~ '^0(?:\.0+)?$'),
	CONSTRAINT "analysis_block_destination_credits_format" CHECK ("engine"."analysis_block"."destination_credits_total" ~ '^(?:0|[1-9][0-9]*)(?:\.[0-9]{1,18})?$'
        AND "engine"."analysis_block"."destination_credits_total" !~ '^0(?:\.0+)?$'),
	CONSTRAINT "analysis_block_credits_system_non_blank" CHECK (btrim("engine"."analysis_block"."credits_system") <> '')
);
--> statement-breakpoint
CREATE TABLE "engine"."analysis_claim" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"block_id" uuid NOT NULL,
	"fragment_id" uuid NOT NULL,
	"quoted_text" text NOT NULL,
	"rationale" text NOT NULL,
	CONSTRAINT "analysis_claim_quoted_text_non_blank" CHECK (btrim("engine"."analysis_claim"."quoted_text") <> ''),
	CONSTRAINT "analysis_claim_rationale_non_blank" CHECK (btrim("engine"."analysis_claim"."rationale") <> '')
);
--> statement-breakpoint
CREATE TABLE "engine"."analysis_doubt" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"analysis_id" uuid NOT NULL,
	"block_id" uuid,
	"code" text NOT NULL,
	"message" text NOT NULL,
	"source_url" text,
	CONSTRAINT "analysis_doubt_code_non_blank" CHECK (btrim("engine"."analysis_doubt"."code") <> ''),
	CONSTRAINT "analysis_doubt_message_non_blank" CHECK (btrim("engine"."analysis_doubt"."message") <> ''),
	CONSTRAINT "analysis_doubt_source_url_http" CHECK ("engine"."analysis_doubt"."source_url" IS NULL OR "engine"."analysis_doubt"."source_url" ~ '^https?://')
);
--> statement-breakpoint
ALTER TABLE "engine"."analysis_block" ADD CONSTRAINT "analysis_block_analysis_id_analysis_id_fk" FOREIGN KEY ("analysis_id") REFERENCES "engine"."analysis"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "engine"."analysis_claim" ADD CONSTRAINT "analysis_claim_block_id_analysis_block_id_fk" FOREIGN KEY ("block_id") REFERENCES "engine"."analysis_block"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "engine"."analysis_doubt" ADD CONSTRAINT "analysis_doubt_analysis_id_analysis_id_fk" FOREIGN KEY ("analysis_id") REFERENCES "engine"."analysis"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "engine"."analysis_doubt" ADD CONSTRAINT "analysis_doubt_block_id_analysis_block_id_fk" FOREIGN KEY ("block_id") REFERENCES "engine"."analysis_block"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "analysis_user_created_idx" ON "engine"."analysis" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "analysis_fingerprint_idx" ON "engine"."analysis" USING btree ("input_fingerprint","status","is_partial");--> statement-breakpoint
CREATE INDEX "analysis_context_dest_idx" ON "engine"."analysis" USING btree ("context_id","destination_institution_id");--> statement-breakpoint
CREATE INDEX "analysis_block_analysis_idx" ON "engine"."analysis_block" USING btree ("analysis_id","block_index");--> statement-breakpoint
CREATE INDEX "analysis_claim_block_idx" ON "engine"."analysis_claim" USING btree ("block_id");--> statement-breakpoint
CREATE INDEX "analysis_doubt_analysis_idx" ON "engine"."analysis_doubt" USING btree ("analysis_id");--> statement-breakpoint
CREATE INDEX "analysis_doubt_block_idx" ON "engine"."analysis_doubt" USING btree ("block_id");