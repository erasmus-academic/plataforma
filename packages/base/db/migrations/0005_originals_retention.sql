CREATE TABLE "sources"."capture_purge" (
	"capture_id" uuid PRIMARY KEY NOT NULL,
	"purged_at" timestamp with time zone DEFAULT now() NOT NULL,
	"reason" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "sources"."capture_purge" ADD CONSTRAINT "capture_purge_capture_id_capture_id_fk" FOREIGN KEY ("capture_id") REFERENCES "sources"."capture"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "capture_file_key_idx" ON "sources"."capture" USING btree ("file_key");