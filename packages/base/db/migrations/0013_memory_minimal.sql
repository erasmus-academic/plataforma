CREATE SCHEMA "memory";
--> statement-breakpoint
CREATE TABLE "memory"."analysis_dependency" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"analysis_memory_id" uuid NOT NULL,
	"dependency_kind" text NOT NULL,
	"dependency_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "analysis_dependency_unique" UNIQUE("analysis_memory_id","dependency_kind","dependency_id"),
	CONSTRAINT "analysis_dependency_kind" CHECK ("memory"."analysis_dependency"."dependency_kind" IN ('course_edition', 'rule'))
);
--> statement-breakpoint
CREATE TABLE "memory"."analysis_memory" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"analysis_id" uuid NOT NULL,
	"input_fingerprint" text NOT NULL,
	"is_partial" boolean NOT NULL,
	"similarity_model_version" text NOT NULL,
	"llm_model_version" text,
	"prompt_version" text,
	"review_status" text DEFAULT 'current' NOT NULL,
	"needs_review_reason" text,
	"marked_for_review_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "analysis_memory_analysis_id_unique" UNIQUE("analysis_id"),
	CONSTRAINT "analysis_memory_fingerprint_format" CHECK ("memory"."analysis_memory"."input_fingerprint" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "analysis_memory_similarity_version_non_blank" CHECK (btrim("memory"."analysis_memory"."similarity_model_version") <> ''),
	CONSTRAINT "analysis_memory_partial_coherence" CHECK (("memory"."analysis_memory"."is_partial" = false
        AND "memory"."analysis_memory"."llm_model_version" IS NOT NULL
        AND btrim("memory"."analysis_memory"."llm_model_version") <> ''
        AND ("memory"."analysis_memory"."prompt_version" IS NULL OR btrim("memory"."analysis_memory"."prompt_version") <> ''))
      OR ("memory"."analysis_memory"."is_partial" = true
        AND "memory"."analysis_memory"."llm_model_version" IS NULL
        AND "memory"."analysis_memory"."prompt_version" IS NULL)),
	CONSTRAINT "analysis_memory_review_status" CHECK ("memory"."analysis_memory"."review_status" IN ('current', 'needs_review')),
	CONSTRAINT "analysis_memory_review_metadata_coherence" CHECK (("memory"."analysis_memory"."review_status" = 'current'
        AND "memory"."analysis_memory"."needs_review_reason" IS NULL
        AND "memory"."analysis_memory"."marked_for_review_at" IS NULL)
      OR ("memory"."analysis_memory"."review_status" = 'needs_review'
        AND "memory"."analysis_memory"."needs_review_reason" IS NOT NULL
        AND btrim("memory"."analysis_memory"."needs_review_reason") <> ''
        AND "memory"."analysis_memory"."marked_for_review_at" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "memory"."invalidation_event" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"analysis_memory_id" uuid NOT NULL,
	"trigger_kind" text NOT NULL,
	"previous_version_id" uuid NOT NULL,
	"new_version_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "invalidation_event_idempotency_unique" UNIQUE("analysis_memory_id","trigger_kind","previous_version_id","new_version_id"),
	CONSTRAINT "invalidation_event_trigger_kind" CHECK ("memory"."invalidation_event"."trigger_kind" IN ('course_edition_superseded', 'rule_version_published')),
	CONSTRAINT "invalidation_event_distinct_versions" CHECK ("memory"."invalidation_event"."previous_version_id" <> "memory"."invalidation_event"."new_version_id")
);
--> statement-breakpoint
ALTER TABLE "memory"."analysis_dependency" ADD CONSTRAINT "analysis_dependency_analysis_memory_id_analysis_memory_id_fk" FOREIGN KEY ("analysis_memory_id") REFERENCES "memory"."analysis_memory"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "memory"."invalidation_event" ADD CONSTRAINT "invalidation_event_analysis_memory_id_analysis_memory_id_fk" FOREIGN KEY ("analysis_memory_id") REFERENCES "memory"."analysis_memory"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "analysis_dependency_lookup_idx" ON "memory"."analysis_dependency" USING btree ("dependency_kind","dependency_id");--> statement-breakpoint
CREATE INDEX "analysis_memory_lookup_idx" ON "memory"."analysis_memory" USING btree ("input_fingerprint","review_status","is_partial");--> statement-breakpoint
CREATE INDEX "analysis_memory_review_status_idx" ON "memory"."analysis_memory" USING btree ("review_status");--> statement-breakpoint
CREATE INDEX "invalidation_event_memory_idx" ON "memory"."invalidation_event" USING btree ("analysis_memory_id");