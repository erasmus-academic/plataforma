CREATE SCHEMA "institutions";
--> statement-breakpoint
CREATE TABLE "institutions"."centre" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"source_url" text NOT NULL,
	"source_quote" text NOT NULL,
	"institution_id" uuid NOT NULL,
	"name" text NOT NULL,
	CONSTRAINT "centre_institution_id_id_unique" UNIQUE("institution_id","id"),
	CONSTRAINT "centre_institution_id_name_unique" UNIQUE("institution_id","name"),
	CONSTRAINT "source_required" CHECK ("institutions"."centre"."source_url" ~* '^https?://[^[:space:]]+$'
      AND "institutions"."centre"."source_quote" ~ '[^[:space:]]')
);
--> statement-breakpoint
CREATE TABLE "institutions"."degree" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"source_url" text NOT NULL,
	"source_quote" text NOT NULL,
	"institution_id" uuid NOT NULL,
	"centre_id" uuid,
	"name" text NOT NULL,
	"level" text NOT NULL,
	CONSTRAINT "source_required" CHECK ("institutions"."degree"."source_url" ~* '^https?://[^[:space:]]+$'
      AND "institutions"."degree"."source_quote" ~ '[^[:space:]]')
);
--> statement-breakpoint
CREATE TABLE "institutions"."institution" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"source_url" text NOT NULL,
	"source_quote" text NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"country" text NOT NULL,
	"website" text NOT NULL,
	"erasmus_code" text,
	CONSTRAINT "institution_code_unique" UNIQUE("code"),
	CONSTRAINT "source_required" CHECK ("institutions"."institution"."source_url" ~* '^https?://[^[:space:]]+$'
      AND "institutions"."institution"."source_quote" ~ '[^[:space:]]')
);
--> statement-breakpoint
CREATE TABLE "institutions"."plan_cohort" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"source_url" text NOT NULL,
	"source_quote" text NOT NULL,
	"degree_id" uuid NOT NULL,
	"study_plan_id" uuid NOT NULL,
	"academic_year" text NOT NULL,
	CONSTRAINT "plan_cohort_degree_id_academic_year_unique" UNIQUE("degree_id","academic_year"),
	CONSTRAINT "source_required" CHECK ("institutions"."plan_cohort"."source_url" ~* '^https?://[^[:space:]]+$'
      AND "institutions"."plan_cohort"."source_quote" ~ '[^[:space:]]'),
	CONSTRAINT "academic_year_format" CHECK (CASE
    WHEN "institutions"."plan_cohort"."academic_year" ~ '^[1-9][0-9]{3}-[0-9]{2}$'
    THEN (left("institutions"."plan_cohort"."academic_year", 4)::integer + 1) % 100 = right("institutions"."plan_cohort"."academic_year", 2)::integer
    ELSE false END)
);
--> statement-breakpoint
CREATE TABLE "institutions"."study_plan" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"source_url" text NOT NULL,
	"source_quote" text NOT NULL,
	"valid_from" date NOT NULL,
	"valid_until" date,
	"degree_id" uuid NOT NULL,
	"code" text NOT NULL,
	"previous_id" uuid,
	CONSTRAINT "study_plan_previous_id_unique" UNIQUE("previous_id"),
	CONSTRAINT "study_plan_degree_id_id_unique" UNIQUE("degree_id","id"),
	CONSTRAINT "source_required" CHECK ("institutions"."study_plan"."source_url" ~* '^https?://[^[:space:]]+$'
      AND "institutions"."study_plan"."source_quote" ~ '[^[:space:]]'),
	CONSTRAINT "validity_order" CHECK ("institutions"."study_plan"."valid_until" >= "institutions"."study_plan"."valid_from")
);
--> statement-breakpoint
CREATE TABLE "institutions"."vocabulary_term" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"source_url" text NOT NULL,
	"source_quote" text NOT NULL,
	"valid_from" date NOT NULL,
	"valid_until" date,
	"institution_id" uuid NOT NULL,
	"key" text NOT NULL,
	"label" text NOT NULL,
	"scope" text NOT NULL,
	CONSTRAINT "vocabulary_term_institution_id_key_scope_valid_from_unique" UNIQUE("institution_id","key","scope","valid_from"),
	CONSTRAINT "source_required" CHECK ("institutions"."vocabulary_term"."source_url" ~* '^https?://[^[:space:]]+$'
      AND "institutions"."vocabulary_term"."source_quote" ~ '[^[:space:]]'),
	CONSTRAINT "validity_order" CHECK ("institutions"."vocabulary_term"."valid_until" >= "institutions"."vocabulary_term"."valid_from")
);
--> statement-breakpoint
ALTER TABLE "institutions"."centre" ADD CONSTRAINT "centre_institution_id_institution_id_fk" FOREIGN KEY ("institution_id") REFERENCES "institutions"."institution"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "institutions"."degree" ADD CONSTRAINT "degree_institution_id_institution_id_fk" FOREIGN KEY ("institution_id") REFERENCES "institutions"."institution"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "institutions"."degree" ADD CONSTRAINT "degree_institution_id_centre_id_centre_institution_id_id_fk" FOREIGN KEY ("institution_id","centre_id") REFERENCES "institutions"."centre"("institution_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "institutions"."plan_cohort" ADD CONSTRAINT "plan_cohort_degree_id_study_plan_id_study_plan_degree_id_id_fk" FOREIGN KEY ("degree_id","study_plan_id") REFERENCES "institutions"."study_plan"("degree_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "institutions"."study_plan" ADD CONSTRAINT "study_plan_degree_id_degree_id_fk" FOREIGN KEY ("degree_id") REFERENCES "institutions"."degree"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "institutions"."study_plan" ADD CONSTRAINT "study_plan_degree_id_previous_id_study_plan_degree_id_id_fk" FOREIGN KEY ("degree_id","previous_id") REFERENCES "institutions"."study_plan"("degree_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "institutions"."vocabulary_term" ADD CONSTRAINT "vocabulary_term_institution_id_institution_id_fk" FOREIGN KEY ("institution_id") REFERENCES "institutions"."institution"("id") ON DELETE restrict ON UPDATE no action;