CREATE TABLE "stock_movements" (
	"section_id" uuid NOT NULL,
	"business_date" date NOT NULL,
	"shift" "shift" NOT NULL,
	"product_id" uuid NOT NULL,
	"product_name" varchar(120) NOT NULL,
	"receipt" numeric(12, 3),
	"rejection" numeric(12, 3),
	"entered_by" varchar(80) NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "stock_movements_section_id_business_date_shift_product_id_pk" PRIMARY KEY("section_id","business_date","shift","product_id"),
	CONSTRAINT "stock_movements_shift_check" CHECK ("stock_movements"."shift" IN ('MORNING', 'EVENING')),
	CONSTRAINT "stock_movements_receipt_nonneg" CHECK ("stock_movements"."receipt" IS NULL OR "stock_movements"."receipt" >= 0),
	CONSTRAINT "stock_movements_rejection_nonneg" CHECK ("stock_movements"."rejection" IS NULL OR "stock_movements"."rejection" >= 0)
);
--> statement-breakpoint
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_section_id_sections_id_fk" FOREIGN KEY ("section_id") REFERENCES "public"."sections"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "stock_movements_date_idx" ON "stock_movements" USING btree ("business_date");