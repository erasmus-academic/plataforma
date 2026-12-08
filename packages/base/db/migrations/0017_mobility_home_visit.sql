CREATE TABLE "mobility"."home_visit" (
	"user_id" text PRIMARY KEY NOT NULL,
	"last_seen_at" timestamp with time zone NOT NULL,
	"since_at" timestamp with time zone,
	CONSTRAINT "home_visit_since_before_last_seen" CHECK ("mobility"."home_visit"."since_at" IS NULL OR "mobility"."home_visit"."since_at" <= "mobility"."home_visit"."last_seen_at")
);
