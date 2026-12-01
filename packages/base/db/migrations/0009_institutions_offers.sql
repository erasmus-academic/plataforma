CREATE TABLE "institutions"."agreement" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"source_url" text NOT NULL,
	"source_quote" text NOT NULL,
	"valid_from" date NOT NULL,
	"valid_until" date,
	"programme_id" uuid NOT NULL,
	"origin_institution_id" uuid NOT NULL,
	"origin_centre_id" uuid,
	"destination_institution_id" uuid NOT NULL,
	"destination_centre_id" uuid,
	"code" text,
	"isced_code" text,
	CONSTRAINT "agreement_origin_institution_id_programme_id_id_unique" UNIQUE("origin_institution_id","programme_id","id"),
	CONSTRAINT "source_required" CHECK ("institutions"."agreement"."source_url" ~* '^https?://[^[:space:]]+$'
      AND "institutions"."agreement"."source_quote" ~ '[^[:space:]]'),
	CONSTRAINT "validity_order" CHECK ("institutions"."agreement"."valid_until" >= "institutions"."agreement"."valid_from"),
	CONSTRAINT "agreement_distinct_institutions" CHECK ("institutions"."agreement"."origin_institution_id" <> "institutions"."agreement"."destination_institution_id")
);
--> statement-breakpoint
CREATE TABLE "institutions"."call" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"source_url" text NOT NULL,
	"source_quote" text NOT NULL,
	"programme_id" uuid NOT NULL,
	"institution_id" uuid NOT NULL,
	"academic_year" text NOT NULL,
	"title" text NOT NULL,
	"application_opens_at" date,
	"application_closes_at" date,
	"deadlines" jsonb DEFAULT '[]'::jsonb NOT NULL,
	CONSTRAINT "call_programme_id_institution_id_academic_year_unique" UNIQUE("programme_id","institution_id","academic_year"),
	CONSTRAINT "call_institution_id_programme_id_id_unique" UNIQUE("institution_id","programme_id","id"),
	CONSTRAINT "source_required" CHECK ("institutions"."call"."source_url" ~* '^https?://[^[:space:]]+$'
      AND "institutions"."call"."source_quote" ~ '[^[:space:]]'),
	CONSTRAINT "academic_year_format" CHECK (CASE
    WHEN "institutions"."call"."academic_year" ~ '^[1-9][0-9]{3}-[0-9]{2}$'
    THEN (left("institutions"."call"."academic_year", 4)::integer + 1) % 100 = right("institutions"."call"."academic_year", 2)::integer
    ELSE false END),
	CONSTRAINT "call_title_non_empty" CHECK (btrim("institutions"."call"."title") <> ''),
	CONSTRAINT "call_application_window_order" CHECK ("institutions"."call"."application_opens_at" IS NULL
        OR "institutions"."call"."application_closes_at" IS NULL
        OR "institutions"."call"."application_closes_at" >= "institutions"."call"."application_opens_at"),
	CONSTRAINT "call_deadlines_array" CHECK (jsonb_typeof("institutions"."call"."deadlines") = 'array')
);
--> statement-breakpoint
CREATE TABLE "institutions"."offer" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"source_url" text NOT NULL,
	"source_quote" text NOT NULL,
	"origin_institution_id" uuid NOT NULL,
	"programme_id" uuid NOT NULL,
	"call_id" uuid NOT NULL,
	"agreement_id" uuid NOT NULL,
	"degree_id" uuid NOT NULL,
	"places" integer NOT NULL,
	"months" numeric(5, 2),
	"level" text,
	"languages" text[] DEFAULT '{}'::text[] NOT NULL,
	"language_requirement" text,
	"notes" text,
	CONSTRAINT "source_required" CHECK ("institutions"."offer"."source_url" ~* '^https?://[^[:space:]]+$'
      AND "institutions"."offer"."source_quote" ~ '[^[:space:]]'),
	CONSTRAINT "offer_places_positive" CHECK ("institutions"."offer"."places" > 0),
	CONSTRAINT "offer_months_positive" CHECK ("institutions"."offer"."months" IS NULL OR "institutions"."offer"."months" > 0)
);
--> statement-breakpoint
CREATE TABLE "institutions"."programme" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"source_url" text NOT NULL,
	"source_quote" text NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"description" text,
	CONSTRAINT "programme_code_unique" UNIQUE("code"),
	CONSTRAINT "source_required" CHECK ("institutions"."programme"."source_url" ~* '^https?://[^[:space:]]+$'
      AND "institutions"."programme"."source_quote" ~ '[^[:space:]]'),
	CONSTRAINT "programme_code_non_empty" CHECK (btrim("institutions"."programme"."code") <> ''),
	CONSTRAINT "programme_name_non_empty" CHECK (btrim("institutions"."programme"."name") <> '')
);
--> statement-breakpoint
ALTER TABLE "institutions"."agreement" ADD CONSTRAINT "agreement_programme_id_programme_id_fk" FOREIGN KEY ("programme_id") REFERENCES "institutions"."programme"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "institutions"."agreement" ADD CONSTRAINT "agreement_origin_institution_id_institution_id_fk" FOREIGN KEY ("origin_institution_id") REFERENCES "institutions"."institution"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "institutions"."agreement" ADD CONSTRAINT "agreement_destination_institution_id_institution_id_fk" FOREIGN KEY ("destination_institution_id") REFERENCES "institutions"."institution"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "institutions"."agreement" ADD CONSTRAINT "agreement_origin_institution_id_origin_centre_id_centre_institution_id_id_fk" FOREIGN KEY ("origin_institution_id","origin_centre_id") REFERENCES "institutions"."centre"("institution_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "institutions"."agreement" ADD CONSTRAINT "agreement_destination_institution_id_destination_centre_id_centre_institution_id_id_fk" FOREIGN KEY ("destination_institution_id","destination_centre_id") REFERENCES "institutions"."centre"("institution_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "institutions"."call" ADD CONSTRAINT "call_programme_id_programme_id_fk" FOREIGN KEY ("programme_id") REFERENCES "institutions"."programme"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "institutions"."call" ADD CONSTRAINT "call_institution_id_institution_id_fk" FOREIGN KEY ("institution_id") REFERENCES "institutions"."institution"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "institutions"."offer" ADD CONSTRAINT "offer_origin_institution_id_programme_id_call_id_call_institution_id_programme_id_id_fk" FOREIGN KEY ("origin_institution_id","programme_id","call_id") REFERENCES "institutions"."call"("institution_id","programme_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "institutions"."offer" ADD CONSTRAINT "offer_origin_institution_id_programme_id_agreement_id_agreement_origin_institution_id_programme_id_id_fk" FOREIGN KEY ("origin_institution_id","programme_id","agreement_id") REFERENCES "institutions"."agreement"("origin_institution_id","programme_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "institutions"."offer" ADD CONSTRAINT "offer_origin_institution_id_degree_id_degree_institution_id_id_fk" FOREIGN KEY ("origin_institution_id","degree_id") REFERENCES "institutions"."degree"("institution_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "offer_call_degree_idx" ON "institutions"."offer" USING btree ("call_id","degree_id");--> statement-breakpoint
CREATE INDEX "offer_agreement_idx" ON "institutions"."offer" USING btree ("agreement_id");