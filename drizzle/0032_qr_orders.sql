-- QR ordering phase 2: guest orders (real and test mode copies), their items, per-day numbers
-- and status history; a small table for limits on the public order form; and three role switches
-- (Prepares orders, Hands over orders, Takes QR payments), off for every existing role.
-- Additive only: nothing existing changes, and old code keeps working with these columns.
CREATE TABLE "qr_order_counters" (
	"business_date" date PRIMARY KEY NOT NULL,
	"last" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "qr_order_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"order_id" uuid NOT NULL,
	"from_status" varchar(12),
	"to_status" varchar(12) NOT NULL,
	"note" varchar(200),
	"user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "qr_order_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"order_id" uuid NOT NULL,
	"menu_item_id" uuid NOT NULL,
	"name" varchar(80) NOT NULL,
	"price_paise" bigint NOT NULL,
	"quantity" integer NOT NULL,
	"notes" varchar(120),
	"prep_section_id" uuid,
	CONSTRAINT "qr_order_items_quantity_range" CHECK ("qr_order_items"."quantity" >= 1 AND "qr_order_items"."quantity" <= 50)
);
--> statement-breakpoint
CREATE TABLE "qr_orders" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_date" date NOT NULL,
	"number" integer NOT NULL,
	"show_id" uuid NOT NULL,
	"screen_id" uuid NOT NULL,
	"delivery" varchar(10) NOT NULL,
	"seat" varchar(4),
	"status" varchar(12) DEFAULT 'placed' NOT NULL,
	"guest_name" varchar(60) NOT NULL,
	"guest_phone" varchar(15),
	"notes" varchar(200),
	"subtotal_paise" bigint NOT NULL,
	"idempotency_key" varchar(64) NOT NULL,
	"guest_key" varchar(32) NOT NULL,
	"paid_at" timestamp with time zone,
	"paid_by" uuid,
	"payment_method" varchar(10),
	"handed_over_at" timestamp with time zone,
	"handed_over_by" uuid,
	"cancelled_at" timestamp with time zone,
	"cancelled_by" uuid,
	"cancel_reason" varchar(200),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "qr_orders_delivery_valid" CHECK ("qr_orders"."delivery" IN ('seat', 'interval', 'collect')),
	CONSTRAINT "qr_orders_status_valid" CHECK ("qr_orders"."status" IN ('placed', 'accepted', 'preparing', 'ready', 'served', 'cancelled')),
	CONSTRAINT "qr_orders_seat_needed" CHECK ("qr_orders"."delivery" = 'collect' OR "qr_orders"."seat" IS NOT NULL),
	CONSTRAINT "qr_orders_payment_method_valid" CHECK ("qr_orders"."payment_method" IS NULL OR "qr_orders"."payment_method" IN ('cash', 'card', 'upi')),
	CONSTRAINT "qr_orders_paid_complete" CHECK (("qr_orders"."paid_at" IS NULL) = ("qr_orders"."payment_method" IS NULL)),
	CONSTRAINT "qr_orders_subtotal_range" CHECK ("qr_orders"."subtotal_paise" >= 0)
);
--> statement-breakpoint
CREATE TABLE "qr_rate_limits" (
	"key" varchar(120) PRIMARY KEY NOT NULL,
	"hits" integer DEFAULT 0 NOT NULL,
	"window_start" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "test"."qr_order_counters" (
	"business_date" date PRIMARY KEY NOT NULL,
	"last" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "test"."qr_order_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"order_id" uuid NOT NULL,
	"from_status" varchar(12),
	"to_status" varchar(12) NOT NULL,
	"note" varchar(200),
	"user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "test"."qr_order_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"order_id" uuid NOT NULL,
	"menu_item_id" uuid NOT NULL,
	"name" varchar(80) NOT NULL,
	"price_paise" bigint NOT NULL,
	"quantity" integer NOT NULL,
	"notes" varchar(120),
	"prep_section_id" uuid,
	CONSTRAINT "qr_order_items_quantity_range" CHECK ("test"."qr_order_items"."quantity" >= 1 AND "test"."qr_order_items"."quantity" <= 50)
);
--> statement-breakpoint
CREATE TABLE "test"."qr_orders" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_date" date NOT NULL,
	"number" integer NOT NULL,
	"show_id" uuid NOT NULL,
	"screen_id" uuid NOT NULL,
	"delivery" varchar(10) NOT NULL,
	"seat" varchar(4),
	"status" varchar(12) DEFAULT 'placed' NOT NULL,
	"guest_name" varchar(60) NOT NULL,
	"guest_phone" varchar(15),
	"notes" varchar(200),
	"subtotal_paise" bigint NOT NULL,
	"idempotency_key" varchar(64) NOT NULL,
	"guest_key" varchar(32) NOT NULL,
	"paid_at" timestamp with time zone,
	"paid_by" uuid,
	"payment_method" varchar(10),
	"handed_over_at" timestamp with time zone,
	"handed_over_by" uuid,
	"cancelled_at" timestamp with time zone,
	"cancelled_by" uuid,
	"cancel_reason" varchar(200),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "qr_orders_delivery_valid" CHECK ("test"."qr_orders"."delivery" IN ('seat', 'interval', 'collect')),
	CONSTRAINT "qr_orders_status_valid" CHECK ("test"."qr_orders"."status" IN ('placed', 'accepted', 'preparing', 'ready', 'served', 'cancelled')),
	CONSTRAINT "qr_orders_seat_needed" CHECK ("test"."qr_orders"."delivery" = 'collect' OR "test"."qr_orders"."seat" IS NOT NULL),
	CONSTRAINT "qr_orders_payment_method_valid" CHECK ("test"."qr_orders"."payment_method" IS NULL OR "test"."qr_orders"."payment_method" IN ('cash', 'card', 'upi')),
	CONSTRAINT "qr_orders_paid_complete" CHECK (("test"."qr_orders"."paid_at" IS NULL) = ("test"."qr_orders"."payment_method" IS NULL)),
	CONSTRAINT "qr_orders_subtotal_range" CHECK ("test"."qr_orders"."subtotal_paise" >= 0)
);
--> statement-breakpoint
ALTER TABLE "roles" ADD COLUMN "prepares_orders" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "roles" ADD COLUMN "hands_over_orders" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "roles" ADD COLUMN "takes_qr_payments" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "qr_order_events" ADD CONSTRAINT "qr_order_events_order_id_qr_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."qr_orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "qr_order_events" ADD CONSTRAINT "qr_order_events_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "qr_order_items" ADD CONSTRAINT "qr_order_items_order_id_qr_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."qr_orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "qr_order_items" ADD CONSTRAINT "qr_order_items_menu_item_id_qr_menu_items_id_fk" FOREIGN KEY ("menu_item_id") REFERENCES "public"."qr_menu_items"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "qr_order_items" ADD CONSTRAINT "qr_order_items_prep_section_id_sections_id_fk" FOREIGN KEY ("prep_section_id") REFERENCES "public"."sections"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "qr_orders" ADD CONSTRAINT "qr_orders_show_id_qr_shows_id_fk" FOREIGN KEY ("show_id") REFERENCES "public"."qr_shows"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "qr_orders" ADD CONSTRAINT "qr_orders_screen_id_qr_screens_id_fk" FOREIGN KEY ("screen_id") REFERENCES "public"."qr_screens"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "qr_orders" ADD CONSTRAINT "qr_orders_paid_by_users_id_fk" FOREIGN KEY ("paid_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "qr_orders" ADD CONSTRAINT "qr_orders_handed_over_by_users_id_fk" FOREIGN KEY ("handed_over_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "qr_orders" ADD CONSTRAINT "qr_orders_cancelled_by_users_id_fk" FOREIGN KEY ("cancelled_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "test"."qr_order_events" ADD CONSTRAINT "qr_order_events_order_id_qr_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "test"."qr_orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "test"."qr_order_events" ADD CONSTRAINT "qr_order_events_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "test"."qr_order_items" ADD CONSTRAINT "qr_order_items_order_id_qr_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "test"."qr_orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "test"."qr_order_items" ADD CONSTRAINT "qr_order_items_menu_item_id_qr_menu_items_id_fk" FOREIGN KEY ("menu_item_id") REFERENCES "public"."qr_menu_items"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "test"."qr_order_items" ADD CONSTRAINT "qr_order_items_prep_section_id_sections_id_fk" FOREIGN KEY ("prep_section_id") REFERENCES "public"."sections"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "test"."qr_orders" ADD CONSTRAINT "qr_orders_show_id_qr_shows_id_fk" FOREIGN KEY ("show_id") REFERENCES "public"."qr_shows"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "test"."qr_orders" ADD CONSTRAINT "qr_orders_screen_id_qr_screens_id_fk" FOREIGN KEY ("screen_id") REFERENCES "public"."qr_screens"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "test"."qr_orders" ADD CONSTRAINT "qr_orders_paid_by_users_id_fk" FOREIGN KEY ("paid_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "test"."qr_orders" ADD CONSTRAINT "qr_orders_handed_over_by_users_id_fk" FOREIGN KEY ("handed_over_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "test"."qr_orders" ADD CONSTRAINT "qr_orders_cancelled_by_users_id_fk" FOREIGN KEY ("cancelled_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "qr_order_events_order_idx" ON "qr_order_events" USING btree ("order_id","created_at");--> statement-breakpoint
CREATE INDEX "qr_order_items_order_idx" ON "qr_order_items" USING btree ("order_id");--> statement-breakpoint
CREATE UNIQUE INDEX "qr_orders_date_number_unique" ON "qr_orders" USING btree ("business_date","number");--> statement-breakpoint
CREATE UNIQUE INDEX "qr_orders_idempotency_unique" ON "qr_orders" USING btree ("idempotency_key");--> statement-breakpoint
CREATE INDEX "qr_orders_status_idx" ON "qr_orders" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "qr_orders_show_idx" ON "qr_orders" USING btree ("show_id");--> statement-breakpoint
CREATE INDEX "qr_order_events_order_idx" ON "test"."qr_order_events" USING btree ("order_id","created_at");--> statement-breakpoint
CREATE INDEX "qr_order_items_order_idx" ON "test"."qr_order_items" USING btree ("order_id");--> statement-breakpoint
CREATE UNIQUE INDEX "qr_orders_date_number_unique" ON "test"."qr_orders" USING btree ("business_date","number");--> statement-breakpoint
CREATE UNIQUE INDEX "qr_orders_idempotency_unique" ON "test"."qr_orders" USING btree ("idempotency_key");--> statement-breakpoint
CREATE INDEX "qr_orders_status_idx" ON "test"."qr_orders" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "qr_orders_show_idx" ON "test"."qr_orders" USING btree ("show_id");