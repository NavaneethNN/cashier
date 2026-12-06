CREATE TYPE "public"."count_stage" AS ENUM('OPENING', 'CLOSING');--> statement-breakpoint
CREATE TABLE "count_drafts" (
	"section_id" uuid NOT NULL,
	"business_date" date NOT NULL,
	"stage" "count_stage" NOT NULL,
	"product_id" uuid NOT NULL,
	"quantity" numeric(12, 3),
	"counted_by" varchar(80),
	"claimed_by" varchar(80),
	"claim_device" uuid,
	"claimed_until" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "count_drafts_section_id_business_date_stage_product_id_pk" PRIMARY KEY("section_id","business_date","stage","product_id"),
	CONSTRAINT "count_drafts_quantity_nonneg" CHECK ("count_drafts"."quantity" IS NULL OR "count_drafts"."quantity" >= 0)
);
--> statement-breakpoint
ALTER TABLE "stock_entry_items" ADD COLUMN "opening_counted_by" varchar(80);--> statement-breakpoint
ALTER TABLE "stock_entry_items" ADD COLUMN "closing_counted_by" varchar(80);--> statement-breakpoint
ALTER TABLE "count_drafts" ADD CONSTRAINT "count_drafts_section_id_sections_id_fk" FOREIGN KEY ("section_id") REFERENCES "public"."sections"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "count_drafts" ADD CONSTRAINT "count_drafts_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "count_drafts_changes_idx" ON "count_drafts" USING btree ("section_id","business_date","stage","updated_at");