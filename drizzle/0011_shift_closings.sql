-- Two closings a day (morning shift, evening shift). Existing counts were the day's
-- night closing, so they become EVENING. Existing Vista uploads become the full day.
ALTER TABLE "stock_entries" ADD COLUMN "shift" "shift" DEFAULT 'EVENING' NOT NULL;--> statement-breakpoint
ALTER TABLE "stock_entries" ALTER COLUMN "shift" DROP DEFAULT;--> statement-breakpoint
DROP INDEX "stock_entries_section_date_unique";--> statement-breakpoint
CREATE UNIQUE INDEX "stock_entries_section_date_shift_unique" ON "stock_entries" USING btree ("section_id","business_date","shift");--> statement-breakpoint
ALTER TABLE "stock_entries" ADD CONSTRAINT "stock_entries_shift_check" CHECK ("stock_entries"."shift" IN ('MORNING', 'EVENING'));--> statement-breakpoint
ALTER TABLE "count_drafts" ADD COLUMN "shift" "shift" DEFAULT 'EVENING' NOT NULL;--> statement-breakpoint
ALTER TABLE "count_drafts" ALTER COLUMN "shift" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "count_drafts" DROP CONSTRAINT "count_drafts_section_id_business_date_stage_product_id_pk";--> statement-breakpoint
ALTER TABLE "count_drafts" ADD CONSTRAINT "count_drafts_section_id_business_date_shift_stage_product_id_pk" PRIMARY KEY("section_id","business_date","shift","stage","product_id");--> statement-breakpoint
DROP INDEX "count_drafts_changes_idx";--> statement-breakpoint
CREATE INDEX "count_drafts_changes_idx" ON "count_drafts" USING btree ("section_id","business_date","shift","stage","updated_at");--> statement-breakpoint
ALTER TABLE "vista_uploads" ADD COLUMN "period" varchar(10) DEFAULT 'day' NOT NULL;--> statement-breakpoint
ALTER TABLE "vista_uploads" ALTER COLUMN "period" DROP DEFAULT;--> statement-breakpoint
DROP INDEX "vista_uploads_date_sheet_unique";--> statement-breakpoint
CREATE UNIQUE INDEX "vista_uploads_date_sheet_period_unique" ON "vista_uploads" USING btree ("business_date","sheet","period");--> statement-breakpoint
ALTER TABLE "vista_uploads" ADD CONSTRAINT "vista_uploads_period_check" CHECK ("vista_uploads"."period" IN ('morning', 'evening', 'day'));
