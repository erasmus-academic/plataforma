CREATE SCHEMA "catalog";
--> statement-breakpoint
CREATE TABLE "catalog"."course" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"institution_id" uuid NOT NULL,
	"code" text NOT NULL,
	"title" text NOT NULL,
	CONSTRAINT "course_institution_id_code_unique" UNIQUE("institution_id","code")
);
--> statement-breakpoint
CREATE TABLE "catalog"."course_edition" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"course_id" uuid NOT NULL,
	"academic_year" text NOT NULL,
	"credits_value" numeric NOT NULL,
	"credits_system" text NOT NULL,
	"period_raw" text,
	"period_normalized" text NOT NULL,
	"languages" text[] NOT NULL,
	"contents" text,
	"learning_outcomes" text,
	"extraction_id" uuid NOT NULL,
	"field_fragment_refs" jsonb NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"supersedes_edition_id" uuid,
	"published_at" timestamp with time zone,
	"published_by" text,
	CONSTRAINT "course_edition_supersedes_edition_id_unique" UNIQUE("supersedes_edition_id"),
	CONSTRAINT "course_edition_lineage_key" UNIQUE("course_id","academic_year","id"),
	CONSTRAINT "course_edition_academic_year" CHECK (CASE
        WHEN "catalog"."course_edition"."academic_year" ~ '^[1-9][0-9]{3}-[0-9]{2}$'
        THEN (left("catalog"."course_edition"."academic_year", 4)::integer + 1) % 100 = right("catalog"."course_edition"."academic_year", 2)::integer
        ELSE false END),
	CONSTRAINT "course_edition_credits_positive" CHECK ("catalog"."course_edition"."credits_value" > 0 AND "catalog"."course_edition"."credits_value" < 'Infinity'::numeric),
	CONSTRAINT "course_edition_period" CHECK ("catalog"."course_edition"."period_normalized" IN ('S1', 'S2', 'anual', 'desconocido')),
	CONSTRAINT "course_edition_refs_object" CHECK (jsonb_typeof("catalog"."course_edition"."field_fragment_refs") = 'object'),
	CONSTRAINT "course_edition_publication" CHECK (("catalog"."course_edition"."status" = 'draft' AND "catalog"."course_edition"."published_at" IS NULL
          AND "catalog"."course_edition"."published_by" IS NULL AND "catalog"."course_edition"."supersedes_edition_id" IS NULL)
        OR ("catalog"."course_edition"."status" = 'published' AND "catalog"."course_edition"."published_at" IS NOT NULL AND "catalog"."course_edition"."published_by" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "catalog"."plan_course" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"study_plan_id" uuid NOT NULL,
	"course_id" uuid NOT NULL,
	"year_of_study" integer,
	"character" text,
	"credits_value" numeric,
	"credits_system" text,
	CONSTRAINT "plan_course_study_plan_id_course_id_unique" UNIQUE("study_plan_id","course_id"),
	CONSTRAINT "plan_course_year_positive" CHECK ("catalog"."plan_course"."year_of_study" > 0),
	CONSTRAINT "plan_course_credits" CHECK (("catalog"."plan_course"."credits_value" IS NULL AND "catalog"."plan_course"."credits_system" IS NULL)
        OR ("catalog"."plan_course"."credits_value" IS NOT NULL AND "catalog"."plan_course"."credits_system" IS NOT NULL
          AND "catalog"."plan_course"."credits_value" > 0 AND "catalog"."plan_course"."credits_value" < 'Infinity'::numeric))
);
--> statement-breakpoint
ALTER TABLE "catalog"."course_edition" ADD CONSTRAINT "course_edition_course_id_course_id_fk" FOREIGN KEY ("course_id") REFERENCES "catalog"."course"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "catalog"."course_edition" ADD CONSTRAINT "course_edition_predecessor_fk" FOREIGN KEY ("course_id","academic_year","supersedes_edition_id") REFERENCES "catalog"."course_edition"("course_id","academic_year","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "catalog"."plan_course" ADD CONSTRAINT "plan_course_course_id_course_id_fk" FOREIGN KEY ("course_id") REFERENCES "catalog"."course"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "course_edition_published_root" ON "catalog"."course_edition" USING btree ("course_id","academic_year") WHERE "catalog"."course_edition"."status" = 'published' AND "catalog"."course_edition"."supersedes_edition_id" IS NULL;--> statement-breakpoint
CREATE INDEX "plan_course_course_idx" ON "catalog"."plan_course" USING btree ("course_id");
--> statement-breakpoint
-- Roots and successors are unique, and every successor points to an already
-- published row. Together these constraints leave exactly one leaf per chain.
CREATE FUNCTION catalog.guard_course_edition()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF TG_OP = 'TRUNCATE' THEN
    RAISE EXCEPTION 'course editions cannot be truncated' USING ERRCODE = '42501';
  END IF;
  IF TG_OP IN ('UPDATE', 'DELETE') AND OLD.status = 'published' THEN
    RAISE EXCEPTION 'published course editions are immutable' USING ERRCODE = '42501';
  END IF;
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  IF NEW.supersedes_edition_id IS NOT NULL AND NOT EXISTS (
    SELECT FROM catalog.course_edition
    WHERE id = NEW.supersedes_edition_id AND status = 'published'
  ) THEN
    RAISE EXCEPTION 'a successor must reference a published course edition'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION catalog.guard_course_edition() FROM PUBLIC;
--> statement-breakpoint
CREATE TRIGGER course_edition_guard
BEFORE INSERT OR UPDATE OR DELETE ON catalog.course_edition
FOR EACH ROW EXECUTE FUNCTION catalog.guard_course_edition();
--> statement-breakpoint
CREATE TRIGGER course_edition_no_truncate
BEFORE TRUNCATE ON catalog.course_edition
FOR EACH STATEMENT EXECUTE FUNCTION catalog.guard_course_edition();
