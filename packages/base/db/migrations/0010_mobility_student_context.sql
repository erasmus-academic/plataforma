CREATE SCHEMA "mobility";
--> statement-breakpoint
CREATE TABLE "mobility"."student_context" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"institution_id" uuid NOT NULL,
	"degree_id" uuid NOT NULL,
	"study_plan_id" uuid,
	"plan_cohort_id" uuid,
	"academic_year" text,
	"period" text NOT NULL,
	"languages" text[] DEFAULT '{}'::text[] NOT NULL,
	"origin_course_ids" uuid[] DEFAULT '{}'::uuid[] NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "student_context_user_id_unique" UNIQUE("user_id"),
	CONSTRAINT "student_context_period" CHECK ("mobility"."student_context"."period" IN ('S1', 'S2', 'anual', 'desconocido')),
	CONSTRAINT "student_context_academic_year" CHECK ("mobility"."student_context"."academic_year" IS NULL OR (
        CASE
          WHEN "mobility"."student_context"."academic_year" ~ '^[1-9][0-9]{3}-[0-9]{2}$'
          THEN (left("mobility"."student_context"."academic_year", 4)::integer + 1) % 100 = right("mobility"."student_context"."academic_year", 2)::integer
          ELSE false
        END
      ))
);
--> statement-breakpoint
CREATE INDEX "student_context_institution_idx" ON "mobility"."student_context" USING btree ("institution_id");