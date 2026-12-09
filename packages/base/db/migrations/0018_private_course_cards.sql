CREATE TABLE "sources"."private_course_card" (
	"extraction_id" uuid NOT NULL,
	"code" text NOT NULL,
	"title" text,
	"quotes" jsonb NOT NULL,
	"quality" jsonb NOT NULL,
	CONSTRAINT "private_course_card_extraction_id_code_pk" PRIMARY KEY("extraction_id","code")
);
--> statement-breakpoint
ALTER TABLE "sources"."private_course_card" ADD CONSTRAINT "private_course_card_extraction_id_extraction_id_fk" FOREIGN KEY ("extraction_id") REFERENCES "sources"."extraction"("id") ON DELETE restrict ON UPDATE no action;