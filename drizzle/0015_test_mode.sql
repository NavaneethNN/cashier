CREATE SCHEMA "test";
--> statement-breakpoint
CREATE TABLE "app_settings" (
	"key" varchar(40) PRIMARY KEY NOT NULL,
	"value" jsonb NOT NULL,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "test"."audit_logs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid,
	"action" varchar(60) NOT NULL,
	"entity_type" varchar(40) NOT NULL,
	"entity_id" text,
	"old_value" jsonb,
	"new_value" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "test"."cash_declaration_denominations" (
	"declaration_id" uuid NOT NULL,
	"denomination_paise" integer NOT NULL,
	"count" integer NOT NULL,
	CONSTRAINT "cash_declaration_denominations_declaration_id_denomination_paise_pk" PRIMARY KEY("declaration_id","denomination_paise"),
	CONSTRAINT "cash_denominations_allowed" CHECK ("test"."cash_declaration_denominations"."denomination_paise" IN (50000, 20000, 10000, 5000, 2000, 1000, 1)),
	CONSTRAINT "cash_denominations_count_nonneg" CHECK ("test"."cash_declaration_denominations"."count" >= 0)
);
--> statement-breakpoint
CREATE TABLE "test"."cash_declarations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"business_date" date NOT NULL,
	"status" "cash_status" DEFAULT 'SUBMITTED' NOT NULL,
	"cash_total_paise" bigint NOT NULL,
	"card_total_paise" bigint NOT NULL,
	"submitted_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cash_declarations_cash_nonneg" CHECK ("test"."cash_declarations"."cash_total_paise" >= 0),
	CONSTRAINT "cash_declarations_card_nonneg" CHECK ("test"."cash_declarations"."card_total_paise" >= 0)
);
--> statement-breakpoint
CREATE TABLE "test"."cash_reconciliations" (
	"user_id" uuid NOT NULL,
	"business_date" date NOT NULL,
	"expected_cash_paise" bigint,
	"expected_card_paise" bigint,
	"entered_by" uuid,
	"entered_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"cash_diff_paise" bigint,
	"card_diff_paise" bigint,
	"overall_diff_paise" bigint,
	"locked_by" uuid,
	"locked_at" timestamp with time zone,
	CONSTRAINT "cash_reconciliations_user_id_business_date_pk" PRIMARY KEY("user_id","business_date"),
	CONSTRAINT "cash_reconciliations_cash_nonneg" CHECK ("test"."cash_reconciliations"."expected_cash_paise" IS NULL OR "test"."cash_reconciliations"."expected_cash_paise" >= 0),
	CONSTRAINT "cash_reconciliations_card_nonneg" CHECK ("test"."cash_reconciliations"."expected_card_paise" IS NULL OR "test"."cash_reconciliations"."expected_card_paise" >= 0)
);
--> statement-breakpoint
CREATE TABLE "test"."cash_reopenings" (
	"user_id" uuid NOT NULL,
	"business_date" date NOT NULL,
	"until" timestamp with time zone NOT NULL,
	"granted_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cash_reopenings_user_id_business_date_pk" PRIMARY KEY("user_id","business_date")
);
--> statement-breakpoint
CREATE TABLE "test"."cash_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"declaration_id" uuid NOT NULL,
	"kind" varchar(10) NOT NULL,
	"status" varchar(10) DEFAULT 'PENDING' NOT NULL,
	"changes" jsonb,
	"cash_paise" bigint NOT NULL,
	"card_paise" bigint NOT NULL,
	"expected_cash_paise" bigint NOT NULL,
	"expected_card_paise" bigint NOT NULL,
	"requested_by" uuid,
	"requested_at" timestamp with time zone DEFAULT now() NOT NULL,
	"responded_at" timestamp with time zone,
	CONSTRAINT "cash_requests_kind_check" CHECK ("test"."cash_requests"."kind" IN ('EDIT', 'LOCK')),
	CONSTRAINT "cash_requests_status_check" CHECK ("test"."cash_requests"."status" IN ('PENDING', 'APPROVED', 'CANCELLED'))
);
--> statement-breakpoint
CREATE TABLE "test"."count_drafts" (
	"section_id" uuid NOT NULL,
	"business_date" date NOT NULL,
	"shift" "shift" NOT NULL,
	"stage" "count_stage" NOT NULL,
	"product_id" uuid NOT NULL,
	"quantity" numeric(12, 3),
	"counted_by" varchar(80),
	"claimed_by" varchar(80),
	"claim_device" uuid,
	"claimed_until" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "count_drafts_section_id_business_date_shift_stage_product_id_pk" PRIMARY KEY("section_id","business_date","shift","stage","product_id"),
	CONSTRAINT "count_drafts_quantity_nonneg" CHECK ("test"."count_drafts"."quantity" IS NULL OR "test"."count_drafts"."quantity" >= 0)
);
--> statement-breakpoint
CREATE TABLE "test"."stock_entries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"section_id" uuid NOT NULL,
	"business_date" date NOT NULL,
	"shift" "shift" NOT NULL,
	"status" "stock_entry_status" DEFAULT 'PENDING' NOT NULL,
	"opening_staff_name" varchar(80),
	"closing_staff_name" varchar(80),
	"opening_submitted_at" timestamp with time zone,
	"closing_submitted_at" timestamp with time zone,
	"closed_at" timestamp with time zone,
	"closed_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "stock_entries_closed_requires_completed" CHECK ("test"."stock_entries"."closed_at" IS NULL OR "test"."stock_entries"."status" = 'COMPLETED'),
	CONSTRAINT "stock_entries_shift_check" CHECK ("test"."stock_entries"."shift" IN ('MORNING', 'EVENING'))
);
--> statement-breakpoint
CREATE TABLE "test"."stock_entry_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"stock_entry_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"product_name" varchar(120) NOT NULL,
	"unit" varchar(30) NOT NULL,
	"display_order" integer NOT NULL,
	"opening_quantity" numeric(12, 3),
	"adjustment_quantity" numeric(12, 3) DEFAULT '0' NOT NULL,
	"closing_quantity" numeric(12, 3),
	"opening_counted_by" varchar(80),
	"closing_counted_by" varchar(80),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "stock_entry_items_opening_nonneg" CHECK ("test"."stock_entry_items"."opening_quantity" >= 0),
	CONSTRAINT "stock_entry_items_closing_nonneg" CHECK ("test"."stock_entry_items"."closing_quantity" IS NULL OR "test"."stock_entry_items"."closing_quantity" >= 0),
	CONSTRAINT "stock_entry_items_available_nonneg" CHECK ("test"."stock_entry_items"."opening_quantity" + "test"."stock_entry_items"."adjustment_quantity" >= 0),
	CONSTRAINT "stock_entry_items_closing_le_available" CHECK ("test"."stock_entry_items"."closing_quantity" IS NULL OR "test"."stock_entry_items"."closing_quantity" <= "test"."stock_entry_items"."opening_quantity" + "test"."stock_entry_items"."adjustment_quantity")
);
--> statement-breakpoint
CREATE TABLE "test"."stock_movements" (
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
	CONSTRAINT "stock_movements_shift_check" CHECK ("test"."stock_movements"."shift" IN ('MORNING', 'EVENING')),
	CONSTRAINT "stock_movements_receipt_nonneg" CHECK ("test"."stock_movements"."receipt" IS NULL OR "test"."stock_movements"."receipt" >= 0),
	CONSTRAINT "stock_movements_rejection_nonneg" CHECK ("test"."stock_movements"."rejection" IS NULL OR "test"."stock_movements"."rejection" >= 0)
);
--> statement-breakpoint
CREATE TABLE "test"."vista_uploads" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_date" date NOT NULL,
	"sheet" varchar(20) NOT NULL,
	"period" varchar(10) NOT NULL,
	"file_name" varchar(255) NOT NULL,
	"rows" jsonb NOT NULL,
	"uploaded_by" uuid,
	"uploaded_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "vista_uploads_sheet_check" CHECK ("test"."vista_uploads"."sheet" IN ('gold', 'lobby-lounge')),
	CONSTRAINT "vista_uploads_period_check" CHECK ("test"."vista_uploads"."period" IN ('morning', 'evening', 'day'))
);
--> statement-breakpoint
ALTER TABLE "app_settings" ADD CONSTRAINT "app_settings_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "test"."audit_logs" ADD CONSTRAINT "audit_logs_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "test"."cash_declaration_denominations" ADD CONSTRAINT "cash_declaration_denominations_declaration_id_cash_declarations_id_fk" FOREIGN KEY ("declaration_id") REFERENCES "test"."cash_declarations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "test"."cash_declarations" ADD CONSTRAINT "cash_declarations_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "test"."cash_reconciliations" ADD CONSTRAINT "cash_reconciliations_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "test"."cash_reconciliations" ADD CONSTRAINT "cash_reconciliations_entered_by_users_id_fk" FOREIGN KEY ("entered_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "test"."cash_reconciliations" ADD CONSTRAINT "cash_reconciliations_locked_by_users_id_fk" FOREIGN KEY ("locked_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "test"."cash_reopenings" ADD CONSTRAINT "cash_reopenings_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "test"."cash_reopenings" ADD CONSTRAINT "cash_reopenings_granted_by_users_id_fk" FOREIGN KEY ("granted_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "test"."cash_requests" ADD CONSTRAINT "cash_requests_declaration_id_cash_declarations_id_fk" FOREIGN KEY ("declaration_id") REFERENCES "test"."cash_declarations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "test"."cash_requests" ADD CONSTRAINT "cash_requests_requested_by_users_id_fk" FOREIGN KEY ("requested_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "test"."count_drafts" ADD CONSTRAINT "count_drafts_section_id_sections_id_fk" FOREIGN KEY ("section_id") REFERENCES "public"."sections"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "test"."count_drafts" ADD CONSTRAINT "count_drafts_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "test"."stock_entries" ADD CONSTRAINT "stock_entries_section_id_sections_id_fk" FOREIGN KEY ("section_id") REFERENCES "public"."sections"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "test"."stock_entries" ADD CONSTRAINT "stock_entries_closed_by_users_id_fk" FOREIGN KEY ("closed_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "test"."stock_entry_items" ADD CONSTRAINT "stock_entry_items_stock_entry_id_stock_entries_id_fk" FOREIGN KEY ("stock_entry_id") REFERENCES "test"."stock_entries"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "test"."stock_entry_items" ADD CONSTRAINT "stock_entry_items_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "test"."stock_movements" ADD CONSTRAINT "stock_movements_section_id_sections_id_fk" FOREIGN KEY ("section_id") REFERENCES "public"."sections"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "test"."stock_movements" ADD CONSTRAINT "stock_movements_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "test"."vista_uploads" ADD CONSTRAINT "vista_uploads_uploaded_by_users_id_fk" FOREIGN KEY ("uploaded_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "audit_logs_created_at_idx" ON "test"."audit_logs" USING btree ("created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "audit_logs_entity_idx" ON "test"."audit_logs" USING btree ("entity_type","entity_id");--> statement-breakpoint
CREATE UNIQUE INDEX "cash_declarations_user_date_unique" ON "test"."cash_declarations" USING btree ("user_id","business_date");--> statement-breakpoint
CREATE INDEX "cash_declarations_date_idx" ON "test"."cash_declarations" USING btree ("business_date");--> statement-breakpoint
CREATE INDEX "cash_requests_declaration_idx" ON "test"."cash_requests" USING btree ("declaration_id");--> statement-breakpoint
CREATE UNIQUE INDEX "cash_requests_one_pending" ON "test"."cash_requests" USING btree ("declaration_id") WHERE "test"."cash_requests"."status" = 'PENDING';--> statement-breakpoint
CREATE INDEX "count_drafts_changes_idx" ON "test"."count_drafts" USING btree ("section_id","business_date","shift","stage","updated_at");--> statement-breakpoint
CREATE UNIQUE INDEX "stock_entries_section_date_shift_unique" ON "test"."stock_entries" USING btree ("section_id","business_date","shift");--> statement-breakpoint
CREATE INDEX "stock_entries_date_idx" ON "test"."stock_entries" USING btree ("business_date");--> statement-breakpoint
CREATE UNIQUE INDEX "stock_entry_items_entry_product_unique" ON "test"."stock_entry_items" USING btree ("stock_entry_id","product_id");--> statement-breakpoint
CREATE INDEX "stock_entry_items_product_idx" ON "test"."stock_entry_items" USING btree ("product_id");--> statement-breakpoint
CREATE INDEX "stock_movements_date_idx" ON "test"."stock_movements" USING btree ("business_date");--> statement-breakpoint
CREATE UNIQUE INDEX "vista_uploads_date_sheet_period_unique" ON "test"."vista_uploads" USING btree ("business_date","sheet","period");