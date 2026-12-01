CREATE TABLE "institutions"."rule" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"source_url" text NOT NULL,
	"source_quote" text NOT NULL,
	"valid_from" date NOT NULL,
	"valid_until" date,
	"institution_id" uuid NOT NULL,
	"centre_id" uuid,
	"degree_id" uuid,
	"study_plan_id" uuid,
	"previous_id" uuid,
	"type" text NOT NULL,
	"params" jsonb NOT NULL,
	"status" text NOT NULL,
	CONSTRAINT "rule_previous_id_unique" UNIQUE("previous_id"),
	CONSTRAINT "source_required" CHECK ("institutions"."rule"."source_url" ~* '^https?://[^[:space:]]+$'
      AND "institutions"."rule"."source_quote" ~ '[^[:space:]]'),
	CONSTRAINT "validity_order" CHECK ("institutions"."rule"."valid_until" >= "institutions"."rule"."valid_from"),
	CONSTRAINT "rule_source_url" CHECK ("institutions"."rule"."source_url" ~ '^[Hh][Tt][Tt][Pp][Ss]?://(([A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+[A-Za-z]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?|((0|[1-9][0-9]?|1[0-9]{2}|2[0-4][0-9]|25[0-5])\.){3}(0|[1-9][0-9]?|1[0-9]{2}|2[0-4][0-9]|25[0-5]))(:([0-9]{1,4}|[0-5][0-9]{4}|6[0-4][0-9]{3}|65[0-4][0-9]{2}|655[0-2][0-9]|6553[0-5]))?([/?#][^\s\\]*)?$'
        AND char_length("institutions"."rule"."source_url") <= 2048),
	CONSTRAINT "rule_source_quote" CHECK ("institutions"."rule"."source_quote" ~ '[^[:space:]   -   　﻿]'
        AND char_length("institutions"."rule"."source_quote") <= 4000),
	CONSTRAINT "rule_plan_requires_degree" CHECK ("institutions"."rule"."study_plan_id" IS NULL OR "institutions"."rule"."degree_id" IS NOT NULL),
	CONSTRAINT "rule_status" CHECK ("institutions"."rule"."status" IN ('draft', 'published')),
	CONSTRAINT "rule_type" CHECK ("institutions"."rule"."type" IN ('block_credits', 'minimum_load', 'period', 'language', 'course_category')),
	CONSTRAINT "rule_params_object" CHECK (jsonb_typeof("institutions"."rule"."params") = 'object')
);
--> statement-breakpoint
ALTER TABLE "institutions"."degree" ADD CONSTRAINT "degree_institution_id_id_unique" UNIQUE("institution_id","id");--> statement-breakpoint
ALTER TABLE "institutions"."degree" ADD CONSTRAINT "degree_institution_id_id_centre_id_unique" UNIQUE("institution_id","id","centre_id");
--> statement-breakpoint
ALTER TABLE "institutions"."rule" ADD CONSTRAINT "rule_institution_id_institution_id_fk" FOREIGN KEY ("institution_id") REFERENCES "institutions"."institution"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "institutions"."rule" ADD CONSTRAINT "rule_previous_id_rule_id_fk" FOREIGN KEY ("previous_id") REFERENCES "institutions"."rule"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "institutions"."rule" ADD CONSTRAINT "rule_institution_id_centre_id_centre_institution_id_id_fk" FOREIGN KEY ("institution_id","centre_id") REFERENCES "institutions"."centre"("institution_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "institutions"."rule" ADD CONSTRAINT "rule_institution_id_degree_id_degree_institution_id_id_fk" FOREIGN KEY ("institution_id","degree_id") REFERENCES "institutions"."degree"("institution_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "institutions"."rule" ADD CONSTRAINT "rule_institution_id_degree_id_centre_id_degree_institution_id_id_centre_id_fk" FOREIGN KEY ("institution_id","degree_id","centre_id") REFERENCES "institutions"."degree"("institution_id","id","centre_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "institutions"."rule" ADD CONSTRAINT "rule_degree_id_study_plan_id_study_plan_degree_id_id_fk" FOREIGN KEY ("degree_id","study_plan_id") REFERENCES "institutions"."study_plan"("degree_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
-- Null-safe lineage validation must also apply to writes outside the service.
CREATE FUNCTION institutions.validate_rule_version()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  prior institutions.rule%ROWTYPE;
BEGIN
  IF NEW.previous_id IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT * INTO prior FROM institutions.rule WHERE id = NEW.previous_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'a rule version must reference an existing version'
      USING ERRCODE = '23503';
  END IF;
  IF ROW(NEW.institution_id, NEW.centre_id, NEW.degree_id, NEW.study_plan_id, NEW.type)
      IS DISTINCT FROM ROW(prior.institution_id, prior.centre_id, prior.degree_id, prior.study_plan_id, prior.type)
    OR NEW.valid_from < prior.valid_from
    OR (prior.status = 'published' AND NEW.status <> 'published')
  THEN
    RAISE EXCEPTION 'inconsistent rule version'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION institutions.validate_rule_version() FROM PUBLIC;
--> statement-breakpoint
CREATE TRIGGER rule_validate_version
BEFORE INSERT ON institutions.rule
FOR EACH ROW EXECUTE FUNCTION institutions.validate_rule_version();
--> statement-breakpoint
CREATE FUNCTION institutions.prevent_rule_mutation()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'institutions.rule is append-only (% is not allowed)', TG_OP
    USING ERRCODE = '42501';
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION institutions.prevent_rule_mutation() FROM PUBLIC;
--> statement-breakpoint
CREATE TRIGGER rule_append_only
BEFORE UPDATE OR DELETE OR TRUNCATE ON institutions.rule
FOR EACH STATEMENT EXECUTE FUNCTION institutions.prevent_rule_mutation();
