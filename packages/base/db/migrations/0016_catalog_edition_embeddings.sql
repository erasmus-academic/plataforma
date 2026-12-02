CREATE TABLE "catalog"."course_edition_embedding" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"course_edition_id" uuid NOT NULL,
	"model_version" text NOT NULL,
	"content_hash" text NOT NULL,
	"dimensions" integer NOT NULL,
	"embedding" double precision[] NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "course_edition_embedding_edition_model_unique" UNIQUE("course_edition_id","model_version"),
	CONSTRAINT "course_edition_embedding_model_non_blank" CHECK (btrim("catalog"."course_edition_embedding"."model_version") <> ''),
	CONSTRAINT "course_edition_embedding_hash_format" CHECK ("catalog"."course_edition_embedding"."content_hash" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "course_edition_embedding_dimensions_positive" CHECK ("catalog"."course_edition_embedding"."dimensions" > 0),
	CONSTRAINT "course_edition_embedding_length_matches" CHECK (array_length("catalog"."course_edition_embedding"."embedding", 1) = "catalog"."course_edition_embedding"."dimensions")
);
--> statement-breakpoint
ALTER TABLE "catalog"."course_edition_embedding" ADD CONSTRAINT "course_edition_embedding_course_edition_id_course_edition_id_fk" FOREIGN KEY ("course_edition_id") REFERENCES "catalog"."course_edition"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "course_edition_embedding_model_idx" ON "catalog"."course_edition_embedding" USING btree ("model_version","course_edition_id");
--> statement-breakpoint
-- Protect catalog.course_edition_embedding against updates, deletes and
-- truncates, even for the schema owner (I2-05a). New model versions insert new
-- rows without mutating previous versions.
CREATE FUNCTION "catalog"."prevent_course_edition_embedding_mutation"()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
BEGIN
	RAISE EXCEPTION 'catalog.course_edition_embedding is append-only (% is not allowed)', TG_OP
		USING ERRCODE = '42501';
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION "catalog"."prevent_course_edition_embedding_mutation"() FROM PUBLIC;
--> statement-breakpoint
CREATE TRIGGER "course_edition_embedding_append_only"
BEFORE UPDATE OR DELETE OR TRUNCATE ON "catalog"."course_edition_embedding"
FOR EACH STATEMENT
EXECUTE FUNCTION "catalog"."prevent_course_edition_embedding_mutation"();