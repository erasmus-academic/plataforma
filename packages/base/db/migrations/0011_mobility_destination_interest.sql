CREATE TABLE "mobility"."destination_interest" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"origin_institution_id" uuid NOT NULL,
	"destination_institution_id" uuid NOT NULL,
	"offer_id" uuid,
	"priority" integer,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "destination_interest_user_destination_unique" UNIQUE("user_id","destination_institution_id"),
	CONSTRAINT "destination_interest_distinct_institutions" CHECK ("mobility"."destination_interest"."origin_institution_id" <> "mobility"."destination_interest"."destination_institution_id"),
	CONSTRAINT "destination_interest_priority_positive" CHECK ("mobility"."destination_interest"."priority" IS NULL OR "mobility"."destination_interest"."priority" > 0)
);
--> statement-breakpoint
CREATE INDEX "destination_interest_user_idx" ON "mobility"."destination_interest" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "destination_interest_origin_institution_idx" ON "mobility"."destination_interest" USING btree ("origin_institution_id");