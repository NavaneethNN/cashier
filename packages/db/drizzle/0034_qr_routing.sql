CREATE TABLE "qr_extra_payments" (
	"razorpay_payment_id" varchar(40) PRIMARY KEY NOT NULL,
	"online_payment_id" uuid NOT NULL,
	"amount_paise" bigint NOT NULL,
	"status" varchar(10) DEFAULT 'refunding' NOT NULL,
	"refund_id" varchar(40),
	"error" varchar(200),
	"tried_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "qr_extra_payments_status_valid" CHECK ("qr_extra_payments"."status" IN ('refunding', 'refunded', 'failed'))
);
--> statement-breakpoint
CREATE TABLE "qr_menu_item_sections" (
	"menu_item_id" uuid NOT NULL,
	"section_id" uuid NOT NULL,
	CONSTRAINT "qr_menu_item_sections_menu_item_id_section_id_pk" PRIMARY KEY("menu_item_id","section_id")
);
--> statement-breakpoint
CREATE TABLE "qr_menu_item_sizes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"menu_item_id" uuid NOT NULL,
	"name" varchar(30) NOT NULL,
	"price_paise" bigint NOT NULL,
	"stock_factor" numeric(12, 3) DEFAULT '1' NOT NULL,
	"display_order" integer NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "qr_menu_item_sizes_price_range" CHECK ("qr_menu_item_sizes"."price_paise" >= 0 AND "qr_menu_item_sizes"."price_paise" <= 10000000),
	CONSTRAINT "qr_menu_item_sizes_factor_positive" CHECK ("qr_menu_item_sizes"."stock_factor" > 0)
);
--> statement-breakpoint
CREATE TABLE "qr_menu_photos" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"mime" varchar(20) NOT NULL,
	"bytes" integer NOT NULL,
	"data" text NOT NULL,
	"uploaded_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "qr_menu_photos_bytes" CHECK ("qr_menu_photos"."bytes" > 0 AND "qr_menu_photos"."bytes" <= 524288),
	CONSTRAINT "qr_menu_photos_mime" CHECK ("qr_menu_photos"."mime" IN ('image/jpeg', 'image/webp'))
);
--> statement-breakpoint
CREATE TABLE "qr_order_parts" (
	"order_id" uuid NOT NULL,
	"part_no" integer NOT NULL,
	"section_id" uuid,
	"status" varchar(12) DEFAULT 'placed' NOT NULL,
	"ready_at" timestamp with time zone,
	"handed_over_at" timestamp with time zone,
	"handed_over_by" uuid,
	"printed_at" timestamp with time zone,
	"printed_by" uuid,
	CONSTRAINT "qr_order_parts_order_id_part_no_pk" PRIMARY KEY("order_id","part_no"),
	CONSTRAINT "qr_order_parts_status_valid" CHECK ("qr_order_parts"."status" IN ('placed', 'accepted', 'preparing', 'ready', 'served', 'cancelled'))
);
--> statement-breakpoint
CREATE TABLE "test"."qr_extra_payments" (
	"razorpay_payment_id" varchar(40) PRIMARY KEY NOT NULL,
	"online_payment_id" uuid NOT NULL,
	"amount_paise" bigint NOT NULL,
	"status" varchar(10) DEFAULT 'refunding' NOT NULL,
	"refund_id" varchar(40),
	"error" varchar(200),
	"tried_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "qr_extra_payments_status_valid" CHECK ("test"."qr_extra_payments"."status" IN ('refunding', 'refunded', 'failed'))
);
--> statement-breakpoint
CREATE TABLE "test"."qr_order_parts" (
	"order_id" uuid NOT NULL,
	"part_no" integer NOT NULL,
	"section_id" uuid,
	"status" varchar(12) DEFAULT 'placed' NOT NULL,
	"ready_at" timestamp with time zone,
	"handed_over_at" timestamp with time zone,
	"handed_over_by" uuid,
	"printed_at" timestamp with time zone,
	"printed_by" uuid,
	CONSTRAINT "qr_order_parts_order_id_part_no_pk" PRIMARY KEY("order_id","part_no"),
	CONSTRAINT "qr_order_parts_status_valid" CHECK ("test"."qr_order_parts"."status" IN ('placed', 'accepted', 'preparing', 'ready', 'served', 'cancelled'))
);
--> statement-breakpoint
ALTER TABLE "qr_orders" ALTER COLUMN "show_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "test"."qr_orders" ALTER COLUMN "show_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "qr_menu_items" ADD COLUMN "photo_id" uuid;--> statement-breakpoint
ALTER TABLE "qr_online_payments" ADD COLUMN "checked_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "qr_order_events" ADD COLUMN "part_no" integer;--> statement-breakpoint
ALTER TABLE "qr_order_items" ADD COLUMN "size_id" uuid;--> statement-breakpoint
ALTER TABLE "qr_order_items" ADD COLUMN "size_name" varchar(30);--> statement-breakpoint
ALTER TABLE "qr_order_items" ADD COLUMN "part_no" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "qr_orders" ADD COLUMN "workflow" varchar(10) DEFAULT 'parts' NOT NULL;--> statement-breakpoint
ALTER TABLE "qr_orders" ADD COLUMN "serve_section_id" uuid;--> statement-breakpoint
ALTER TABLE "qr_screens" ADD COLUMN "blocked_seats" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "qr_screens" ADD COLUMN "row_sections" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "test"."qr_online_payments" ADD COLUMN "checked_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "test"."qr_order_events" ADD COLUMN "part_no" integer;--> statement-breakpoint
ALTER TABLE "test"."qr_order_items" ADD COLUMN "size_id" uuid;--> statement-breakpoint
ALTER TABLE "test"."qr_order_items" ADD COLUMN "size_name" varchar(30);--> statement-breakpoint
ALTER TABLE "test"."qr_order_items" ADD COLUMN "part_no" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "test"."qr_orders" ADD COLUMN "workflow" varchar(10) DEFAULT 'parts' NOT NULL;--> statement-breakpoint
ALTER TABLE "test"."qr_orders" ADD COLUMN "serve_section_id" uuid;--> statement-breakpoint
ALTER TABLE "qr_extra_payments" ADD CONSTRAINT "qr_extra_payments_online_payment_id_qr_online_payments_id_fk" FOREIGN KEY ("online_payment_id") REFERENCES "public"."qr_online_payments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "qr_menu_item_sections" ADD CONSTRAINT "qr_menu_item_sections_menu_item_id_qr_menu_items_id_fk" FOREIGN KEY ("menu_item_id") REFERENCES "public"."qr_menu_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "qr_menu_item_sections" ADD CONSTRAINT "qr_menu_item_sections_section_id_sections_id_fk" FOREIGN KEY ("section_id") REFERENCES "public"."sections"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "qr_menu_item_sizes" ADD CONSTRAINT "qr_menu_item_sizes_menu_item_id_qr_menu_items_id_fk" FOREIGN KEY ("menu_item_id") REFERENCES "public"."qr_menu_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "qr_menu_photos" ADD CONSTRAINT "qr_menu_photos_uploaded_by_users_id_fk" FOREIGN KEY ("uploaded_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "qr_order_parts" ADD CONSTRAINT "qr_order_parts_order_id_qr_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."qr_orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "qr_order_parts" ADD CONSTRAINT "qr_order_parts_section_id_sections_id_fk" FOREIGN KEY ("section_id") REFERENCES "public"."sections"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "qr_order_parts" ADD CONSTRAINT "qr_order_parts_handed_over_by_users_id_fk" FOREIGN KEY ("handed_over_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "qr_order_parts" ADD CONSTRAINT "qr_order_parts_printed_by_users_id_fk" FOREIGN KEY ("printed_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "test"."qr_extra_payments" ADD CONSTRAINT "qr_extra_payments_online_payment_id_qr_online_payments_id_fk" FOREIGN KEY ("online_payment_id") REFERENCES "test"."qr_online_payments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "test"."qr_order_parts" ADD CONSTRAINT "qr_order_parts_order_id_qr_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "test"."qr_orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "test"."qr_order_parts" ADD CONSTRAINT "qr_order_parts_section_id_sections_id_fk" FOREIGN KEY ("section_id") REFERENCES "public"."sections"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "test"."qr_order_parts" ADD CONSTRAINT "qr_order_parts_handed_over_by_users_id_fk" FOREIGN KEY ("handed_over_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "test"."qr_order_parts" ADD CONSTRAINT "qr_order_parts_printed_by_users_id_fk" FOREIGN KEY ("printed_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "qr_extra_payments_payment_idx" ON "qr_extra_payments" USING btree ("online_payment_id");--> statement-breakpoint
CREATE INDEX "qr_menu_item_sizes_item_idx" ON "qr_menu_item_sizes" USING btree ("menu_item_id","display_order");--> statement-breakpoint
CREATE INDEX "qr_extra_payments_payment_idx" ON "test"."qr_extra_payments" USING btree ("online_payment_id");--> statement-breakpoint
ALTER TABLE "qr_menu_items" ADD CONSTRAINT "qr_menu_items_photo_id_qr_menu_photos_id_fk" FOREIGN KEY ("photo_id") REFERENCES "public"."qr_menu_photos"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "qr_order_items" ADD CONSTRAINT "qr_order_items_size_id_qr_menu_item_sizes_id_fk" FOREIGN KEY ("size_id") REFERENCES "public"."qr_menu_item_sizes"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "qr_orders" ADD CONSTRAINT "qr_orders_serve_section_id_sections_id_fk" FOREIGN KEY ("serve_section_id") REFERENCES "public"."sections"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "test"."qr_order_items" ADD CONSTRAINT "qr_order_items_size_id_qr_menu_item_sizes_id_fk" FOREIGN KEY ("size_id") REFERENCES "public"."qr_menu_item_sizes"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "test"."qr_orders" ADD CONSTRAINT "qr_orders_serve_section_id_sections_id_fk" FOREIGN KEY ("serve_section_id") REFERENCES "public"."sections"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "qr_orders" ADD CONSTRAINT "qr_orders_workflow_valid" CHECK ("qr_orders"."workflow" IN ('parts', 'single', 'separate'));--> statement-breakpoint
ALTER TABLE "test"."qr_orders" ADD CONSTRAINT "qr_orders_workflow_valid" CHECK ("test"."qr_orders"."workflow" IN ('parts', 'single', 'separate'));--> statement-breakpoint
-- The one section an item was prepared in becomes the first of the sections that make it.
INSERT INTO "qr_menu_item_sections" ("menu_item_id", "section_id") SELECT "id", "prep_section_id" FROM "qr_menu_items" WHERE "prep_section_id" IS NOT NULL ON CONFLICT DO NOTHING;--> statement-breakpoint
-- Orders placed before orders had parts: one part, where the order itself stands.
INSERT INTO "qr_order_parts" ("order_id", "part_no", "status") SELECT "id", 1, "status" FROM "qr_orders" ON CONFLICT DO NOTHING;--> statement-breakpoint
INSERT INTO "test"."qr_order_parts" ("order_id", "part_no", "status") SELECT "id", 1, "status" FROM "test"."qr_orders" ON CONFLICT DO NOTHING;
