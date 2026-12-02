CREATE TABLE "mobility"."proposal_draft" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"origin_institution_id" uuid NOT NULL,
	"destination_institution_id" uuid NOT NULL,
	"academic_year" text,
	"period" text NOT NULL,
	"title" text NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	"blocks" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"doubts" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "proposal_draft_user_destination_unique" UNIQUE("user_id","destination_institution_id"),
	CONSTRAINT "proposal_draft_distinct_institutions" CHECK ("mobility"."proposal_draft"."origin_institution_id" <> "mobility"."proposal_draft"."destination_institution_id"),
	CONSTRAINT "proposal_draft_period" CHECK ("mobility"."proposal_draft"."period" IN ('S1', 'S2', 'anual', 'desconocido')),
	CONSTRAINT "proposal_draft_academic_year" CHECK ("mobility"."proposal_draft"."academic_year" IS NULL OR (
        CASE
          WHEN "mobility"."proposal_draft"."academic_year" ~ '^[1-9][0-9]{3}-[0-9]{2}$'
          THEN (left("mobility"."proposal_draft"."academic_year", 4)::integer + 1) % 100 = right("mobility"."proposal_draft"."academic_year", 2)::integer
          ELSE false
        END
      )),
	CONSTRAINT "proposal_draft_title_nonempty" CHECK ("mobility"."proposal_draft"."title" ~ '[^[:space:]]' AND char_length("mobility"."proposal_draft"."title") <= 200),
	CONSTRAINT "proposal_draft_revision_positive" CHECK ("mobility"."proposal_draft"."revision" >= 1),
	CONSTRAINT "proposal_draft_blocks_array" CHECK (jsonb_typeof("mobility"."proposal_draft"."blocks") = 'array'),
	CONSTRAINT "proposal_draft_doubts_array" CHECK (jsonb_typeof("mobility"."proposal_draft"."doubts") = 'array')
);
--> statement-breakpoint
CREATE TABLE "mobility"."proposal_export" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"version_id" uuid NOT NULL,
	"user_id" text NOT NULL,
	"origin_institution_id" uuid NOT NULL,
	"format" text DEFAULT 'pdf' NOT NULL,
	"file_key" text NOT NULL,
	"size_bytes" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "proposal_export_version_format_unique" UNIQUE("version_id","format"),
	CONSTRAINT "proposal_export_format" CHECK ("mobility"."proposal_export"."format" = 'pdf'),
	CONSTRAINT "proposal_export_file_key" CHECK ("mobility"."proposal_export"."file_key" ~ '^exports/[0-9a-f]{64}$'),
	CONSTRAINT "proposal_export_size_positive" CHECK ("mobility"."proposal_export"."size_bytes" > 0)
);
--> statement-breakpoint
CREATE TABLE "mobility"."proposal_version" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"draft_id" uuid,
	"user_id" text NOT NULL,
	"origin_institution_id" uuid NOT NULL,
	"destination_institution_id" uuid NOT NULL,
	"version_number" integer NOT NULL,
	"idempotency_key" text NOT NULL,
	"snapshot" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "proposal_version_user_idempotency_unique" UNIQUE("user_id","idempotency_key"),
	CONSTRAINT "proposal_version_user_destination_number_unique" UNIQUE("user_id","destination_institution_id","version_number"),
	CONSTRAINT "proposal_version_distinct_institutions" CHECK ("mobility"."proposal_version"."origin_institution_id" <> "mobility"."proposal_version"."destination_institution_id"),
	CONSTRAINT "proposal_version_number_positive" CHECK ("mobility"."proposal_version"."version_number" >= 1),
	CONSTRAINT "proposal_version_idempotency_nonempty" CHECK ("mobility"."proposal_version"."idempotency_key" ~ '[^[:space:]]' AND char_length("mobility"."proposal_version"."idempotency_key") <= 200),
	CONSTRAINT "proposal_version_snapshot_object" CHECK (jsonb_typeof("mobility"."proposal_version"."snapshot") = 'object')
);
--> statement-breakpoint
ALTER TABLE "mobility"."proposal_export" ADD CONSTRAINT "proposal_export_version_id_proposal_version_id_fk" FOREIGN KEY ("version_id") REFERENCES "mobility"."proposal_version"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "proposal_draft_user_idx" ON "mobility"."proposal_draft" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "proposal_draft_origin_institution_idx" ON "mobility"."proposal_draft" USING btree ("origin_institution_id");--> statement-breakpoint
CREATE INDEX "proposal_export_user_idx" ON "mobility"."proposal_export" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "proposal_version_user_idx" ON "mobility"."proposal_version" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "proposal_version_user_destination_idx" ON "mobility"."proposal_version" USING btree ("user_id","destination_institution_id");--> statement-breakpoint
CREATE FUNCTION mobility.prevent_proposal_version_mutation()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'mobility.proposal_version is immutable (% is not allowed)', TG_OP
    USING ERRCODE = '42501';
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION mobility.prevent_proposal_version_mutation() FROM PUBLIC;
--> statement-breakpoint
CREATE TRIGGER proposal_version_immutable
BEFORE UPDATE OR DELETE OR TRUNCATE ON mobility.proposal_version
FOR EACH STATEMENT EXECUTE FUNCTION mobility.prevent_proposal_version_mutation();
