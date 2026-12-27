CREATE TABLE "vista_uploads" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_date" date NOT NULL,
	"sheet" varchar(20) NOT NULL,
	"file_name" varchar(255) NOT NULL,
	"rows" jsonb NOT NULL,
	"uploaded_by" uuid,
	"uploaded_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "vista_uploads_sheet_check" CHECK ("vista_uploads"."sheet" IN ('gold', 'lobby-lounge'))
);
--> statement-breakpoint
ALTER TABLE "vista_uploads" ADD CONSTRAINT "vista_uploads_uploaded_by_users_id_fk" FOREIGN KEY ("uploaded_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "vista_uploads_date_sheet_unique" ON "vista_uploads" USING btree ("business_date","sheet");