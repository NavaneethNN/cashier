-- QR ordering: online payments (Razorpay keys kept encrypted, one row; guest checkouts in public
-- and test), 'online' as a payment method on QR orders, a daily QR limit per menu item, and staff
-- browsers subscribed to order alerts. Only touches the QR tables added in 0031 and 0032; nothing
-- that exists today changes.
CREATE TABLE "qr_online_payments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"idempotency_key" varchar(64) NOT NULL,
	"amount_paise" bigint NOT NULL,
	"status" varchar(10) DEFAULT 'created' NOT NULL,
	"razorpay_order_id" varchar(40),
	"razorpay_payment_id" varchar(40),
	"request" jsonb NOT NULL,
	"order_id" uuid,
	"paid_at" timestamp with time zone,
	"refund_id" varchar(40),
	"refunded_paise" bigint,
	"refunded_at" timestamp with time zone,
	"refunded_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "qr_online_payments_status_valid" CHECK ("qr_online_payments"."status" IN ('created', 'paid', 'refunded')),
	CONSTRAINT "qr_online_payments_amount_positive" CHECK ("qr_online_payments"."amount_paise" > 0)
);
--> statement-breakpoint
CREATE TABLE "qr_payment_settings" (
	"id" integer PRIMARY KEY DEFAULT 1 NOT NULL,
	"key_id" varchar(60) NOT NULL,
	"key_secret_enc" text NOT NULL,
	"webhook_secret_enc" text NOT NULL,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "qr_payment_settings_single_row" CHECK ("qr_payment_settings"."id" = 1)
);
--> statement-breakpoint
CREATE TABLE "qr_push_subscriptions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"endpoint" text NOT NULL,
	"p256dh" varchar(200) NOT NULL,
	"auth" varchar(100) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "test"."qr_online_payments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"idempotency_key" varchar(64) NOT NULL,
	"amount_paise" bigint NOT NULL,
	"status" varchar(10) DEFAULT 'created' NOT NULL,
	"razorpay_order_id" varchar(40),
	"razorpay_payment_id" varchar(40),
	"request" jsonb NOT NULL,
	"order_id" uuid,
	"paid_at" timestamp with time zone,
	"refund_id" varchar(40),
	"refunded_paise" bigint,
	"refunded_at" timestamp with time zone,
	"refunded_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "qr_online_payments_status_valid" CHECK ("test"."qr_online_payments"."status" IN ('created', 'paid', 'refunded')),
	CONSTRAINT "qr_online_payments_amount_positive" CHECK ("test"."qr_online_payments"."amount_paise" > 0)
);
--> statement-breakpoint
ALTER TABLE "qr_orders" DROP CONSTRAINT "qr_orders_payment_method_valid";--> statement-breakpoint
ALTER TABLE "test"."qr_orders" DROP CONSTRAINT "qr_orders_payment_method_valid";--> statement-breakpoint
ALTER TABLE "qr_menu_items" ADD COLUMN "daily_limit" integer;--> statement-breakpoint
ALTER TABLE "qr_online_payments" ADD CONSTRAINT "qr_online_payments_order_id_qr_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."qr_orders"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "qr_online_payments" ADD CONSTRAINT "qr_online_payments_refunded_by_users_id_fk" FOREIGN KEY ("refunded_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "qr_payment_settings" ADD CONSTRAINT "qr_payment_settings_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "qr_push_subscriptions" ADD CONSTRAINT "qr_push_subscriptions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "test"."qr_online_payments" ADD CONSTRAINT "qr_online_payments_order_id_qr_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "test"."qr_orders"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "test"."qr_online_payments" ADD CONSTRAINT "qr_online_payments_refunded_by_users_id_fk" FOREIGN KEY ("refunded_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "qr_online_payments_idempotency_unique" ON "qr_online_payments" USING btree ("idempotency_key");--> statement-breakpoint
CREATE UNIQUE INDEX "qr_online_payments_rzp_order_unique" ON "qr_online_payments" USING btree ("razorpay_order_id");--> statement-breakpoint
CREATE INDEX "qr_online_payments_created_idx" ON "qr_online_payments" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "qr_online_payments_order_idx" ON "qr_online_payments" USING btree ("order_id");--> statement-breakpoint
CREATE UNIQUE INDEX "qr_push_subscriptions_endpoint_unique" ON "qr_push_subscriptions" USING btree ("endpoint");--> statement-breakpoint
CREATE INDEX "qr_push_subscriptions_user_idx" ON "qr_push_subscriptions" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "qr_online_payments_idempotency_unique" ON "test"."qr_online_payments" USING btree ("idempotency_key");--> statement-breakpoint
CREATE UNIQUE INDEX "qr_online_payments_rzp_order_unique" ON "test"."qr_online_payments" USING btree ("razorpay_order_id");--> statement-breakpoint
CREATE INDEX "qr_online_payments_created_idx" ON "test"."qr_online_payments" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "qr_online_payments_order_idx" ON "test"."qr_online_payments" USING btree ("order_id");--> statement-breakpoint
CREATE INDEX "qr_orders_updated_idx" ON "qr_orders" USING btree ("updated_at");--> statement-breakpoint
CREATE INDEX "qr_orders_updated_idx" ON "test"."qr_orders" USING btree ("updated_at");--> statement-breakpoint
ALTER TABLE "qr_menu_items" ADD CONSTRAINT "qr_menu_items_daily_limit_range" CHECK ("qr_menu_items"."daily_limit" IS NULL OR ("qr_menu_items"."daily_limit" >= 0 AND "qr_menu_items"."daily_limit" <= 100000));--> statement-breakpoint
ALTER TABLE "qr_orders" ADD CONSTRAINT "qr_orders_payment_method_valid" CHECK ("qr_orders"."payment_method" IS NULL OR "qr_orders"."payment_method" IN ('cash', 'card', 'upi', 'online'));--> statement-breakpoint
ALTER TABLE "test"."qr_orders" ADD CONSTRAINT "qr_orders_payment_method_valid" CHECK ("test"."qr_orders"."payment_method" IS NULL OR "test"."qr_orders"."payment_method" IN ('cash', 'card', 'upi', 'online'));