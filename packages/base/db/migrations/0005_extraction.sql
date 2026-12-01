CREATE TABLE "sources"."extraction" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"capture_id" uuid NOT NULL,
	"extractor_version" text NOT NULL,
	"profile_id" text NOT NULL,
	"extracted_fields" jsonb NOT NULL,
	"quality_report" jsonb NOT NULL,
	"pii_removed_count" integer NOT NULL,
	"pii_breakdown" jsonb NOT NULL,
	"extracted_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "extraction_pii_removed_non_negative" CHECK ("sources"."extraction"."pii_removed_count" >= 0)
);
--> statement-breakpoint
CREATE TABLE "sources"."fragment" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"extraction_id" uuid NOT NULL,
	"capture_id" uuid NOT NULL,
	"field" text NOT NULL,
	"order_index" integer NOT NULL,
	"text" text NOT NULL,
	"locator" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "fragment_order_index_non_negative" CHECK ("sources"."fragment"."order_index" >= 0),
	CONSTRAINT "fragment_text_non_empty" CHECK (length(btrim("sources"."fragment"."text")) > 0)
);
--> statement-breakpoint
ALTER TABLE "sources"."extraction" ADD CONSTRAINT "extraction_capture_id_capture_id_fk" FOREIGN KEY ("capture_id") REFERENCES "sources"."capture"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sources"."fragment" ADD CONSTRAINT "fragment_extraction_id_extraction_id_fk" FOREIGN KEY ("extraction_id") REFERENCES "sources"."extraction"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sources"."fragment" ADD CONSTRAINT "fragment_capture_id_capture_id_fk" FOREIGN KEY ("capture_id") REFERENCES "sources"."capture"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "extraction_capture_extracted_at_idx" ON "sources"."extraction" USING btree ("capture_id","extracted_at");--> statement-breakpoint
CREATE UNIQUE INDEX "fragment_extraction_order_idx" ON "sources"."fragment" USING btree ("extraction_id","order_index");--> statement-breakpoint
CREATE INDEX "fragment_capture_idx" ON "sources"."fragment" USING btree ("capture_id");