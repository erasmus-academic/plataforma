CREATE SCHEMA "sources";
--> statement-breakpoint
CREATE TYPE "sources"."capture_review_decision" AS ENUM('in_review', 'published', 'rejected');--> statement-breakpoint
CREATE TYPE "sources"."capture_status" AS ENUM('discovered', 'downloaded', 'unavailable', 'reserved');--> statement-breakpoint
CREATE TYPE "sources"."fetch_outcome" AS ENUM('downloaded', 'not_modified', 'unchanged', 'reserved', 'robots_disallowed', 'unavailable', 'retryable_error', 'failed');--> statement-breakpoint
CREATE TYPE "sources"."robots_status" AS ENUM('allowed', 'disallowed', 'missing', 'error', 'unknown');--> statement-breakpoint
CREATE TYPE "sources"."source_kind" AS ENUM('html', 'pdf', 'index', 'sitemap');--> statement-breakpoint
CREATE TYPE "sources"."source_status" AS ENUM('active', 'paused', 'blocked', 'retired');--> statement-breakpoint
CREATE TYPE "sources"."tdm_reservation" AS ENUM('none', 'reserved', 'unknown');--> statement-breakpoint
CREATE TABLE "sources"."capture" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"source_id" uuid NOT NULL,
	"source_url" text NOT NULL,
	"status" "sources"."capture_status" NOT NULL,
	"captured_at" timestamp with time zone DEFAULT now() NOT NULL,
	"http_status" integer,
	"content_type" text,
	"file_sha256" text,
	"file_size_bytes" integer,
	"file_key" text,
	"normalized_text_sha256" text,
	"normalizer_version" text,
	"etag" text,
	"last_modified" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "capture_non_content_has_no_file" CHECK ("sources"."capture"."status" = 'downloaded' OR ("sources"."capture"."file_key" IS NULL AND "sources"."capture"."file_sha256" IS NULL AND "sources"."capture"."file_size_bytes" IS NULL)),
	CONSTRAINT "capture_file_key_space_prefix" CHECK ("sources"."capture"."file_key" IS NULL OR "sources"."capture"."file_key" LIKE 'captures/%'),
	CONSTRAINT "capture_file_size_non_negative" CHECK ("sources"."capture"."file_size_bytes" IS NULL OR "sources"."capture"."file_size_bytes" >= 0)
);
--> statement-breakpoint
CREATE TABLE "sources"."capture_review" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"capture_id" uuid NOT NULL,
	"decision" "sources"."capture_review_decision" NOT NULL,
	"decided_by" text,
	"notes" text,
	"decided_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sources"."fetch_attempt" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"source_id" uuid NOT NULL,
	"target_url" text NOT NULL,
	"host" text NOT NULL,
	"outcome" "sources"."fetch_outcome" NOT NULL,
	"http_status" integer,
	"attempt_number" integer DEFAULT 1 NOT NULL,
	"capture_id" uuid,
	"error_code" text,
	"duration_ms" integer NOT NULL,
	"attempted_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "fetch_attempt_number_positive" CHECK ("sources"."fetch_attempt"."attempt_number" >= 1),
	CONSTRAINT "fetch_attempt_duration_non_negative" CHECK ("sources"."fetch_attempt"."duration_ms" >= 0)
);
--> statement-breakpoint
CREATE TABLE "sources"."source" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"institution_id" uuid NOT NULL,
	"url" text NOT NULL,
	"kind" "sources"."source_kind" NOT NULL,
	"connector" text NOT NULL,
	"status" "sources"."source_status" DEFAULT 'active' NOT NULL,
	"min_interval_seconds" integer DEFAULT 5 NOT NULL,
	"robots_status" "sources"."robots_status" DEFAULT 'unknown' NOT NULL,
	"robots_checked_at" timestamp with time zone,
	"robots_rules" text,
	"legal_notice_url" text,
	"legal_notice_summary" text,
	"tdm_reservation" "sources"."tdm_reservation" DEFAULT 'unknown' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "source_url_unique" UNIQUE("url"),
	CONSTRAINT "source_min_interval_positive" CHECK ("sources"."source"."min_interval_seconds" > 0)
);
--> statement-breakpoint
ALTER TABLE "sources"."capture" ADD CONSTRAINT "capture_source_id_source_id_fk" FOREIGN KEY ("source_id") REFERENCES "sources"."source"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sources"."capture_review" ADD CONSTRAINT "capture_review_capture_id_capture_id_fk" FOREIGN KEY ("capture_id") REFERENCES "sources"."capture"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sources"."fetch_attempt" ADD CONSTRAINT "fetch_attempt_source_id_source_id_fk" FOREIGN KEY ("source_id") REFERENCES "sources"."source"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sources"."fetch_attempt" ADD CONSTRAINT "fetch_attempt_capture_id_capture_id_fk" FOREIGN KEY ("capture_id") REFERENCES "sources"."capture"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "capture_source_captured_at_idx" ON "sources"."capture" USING btree ("source_id","captured_at");--> statement-breakpoint
CREATE INDEX "capture_source_url_text_hash_idx" ON "sources"."capture" USING btree ("source_id","source_url","normalized_text_sha256");--> statement-breakpoint
CREATE INDEX "capture_review_capture_decided_at_idx" ON "sources"."capture_review" USING btree ("capture_id","decided_at");--> statement-breakpoint
CREATE INDEX "fetch_attempt_host_attempted_at_idx" ON "sources"."fetch_attempt" USING btree ("host","attempted_at");--> statement-breakpoint
CREATE INDEX "fetch_attempt_source_attempted_at_idx" ON "sources"."fetch_attempt" USING btree ("source_id","attempted_at");--> statement-breakpoint
CREATE INDEX "source_institution_id_idx" ON "sources"."source" USING btree ("institution_id");