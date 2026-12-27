CREATE TABLE "qr_refunds" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kind" varchar(10) NOT NULL,
	"amount_paise" bigint NOT NULL,
	"order_id" uuid,
	"online_payment_id" uuid,
	"razorpay_payment_id" varchar(40),
	"reason" varchar(200),
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"given_at" timestamp with time zone,
	"given_by" uuid,
	"given_note" varchar(200),
	CONSTRAINT "qr_refunds_kind_valid" CHECK ("qr_refunds"."kind" IN ('cancelled', 'late', 'double')),
	CONSTRAINT "qr_refunds_amount_positive" CHECK ("qr_refunds"."amount_paise" > 0),
	CONSTRAINT "qr_refunds_given_complete" CHECK ("qr_refunds"."given_at" IS NOT NULL OR ("qr_refunds"."given_by" IS NULL AND "qr_refunds"."given_note" IS NULL))
);
--> statement-breakpoint
CREATE TABLE "test"."qr_refunds" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kind" varchar(10) NOT NULL,
	"amount_paise" bigint NOT NULL,
	"order_id" uuid,
	"online_payment_id" uuid,
	"razorpay_payment_id" varchar(40),
	"reason" varchar(200),
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"given_at" timestamp with time zone,
	"given_by" uuid,
	"given_note" varchar(200),
	CONSTRAINT "qr_refunds_kind_valid" CHECK ("test"."qr_refunds"."kind" IN ('cancelled', 'late', 'double')),
	CONSTRAINT "qr_refunds_amount_positive" CHECK ("test"."qr_refunds"."amount_paise" > 0),
	CONSTRAINT "qr_refunds_given_complete" CHECK ("test"."qr_refunds"."given_at" IS NOT NULL OR ("test"."qr_refunds"."given_by" IS NULL AND "test"."qr_refunds"."given_note" IS NULL))
);
--> statement-breakpoint
ALTER TABLE "qr_online_payments" ADD COLUMN "key_id" varchar(60);--> statement-breakpoint
ALTER TABLE "qr_order_items" ADD COLUMN "stock" jsonb;--> statement-breakpoint
ALTER TABLE "test"."qr_online_payments" ADD COLUMN "key_id" varchar(60);--> statement-breakpoint
ALTER TABLE "test"."qr_order_items" ADD COLUMN "stock" jsonb;--> statement-breakpoint
ALTER TABLE "qr_refunds" ADD CONSTRAINT "qr_refunds_order_id_qr_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."qr_orders"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "qr_refunds" ADD CONSTRAINT "qr_refunds_online_payment_id_qr_online_payments_id_fk" FOREIGN KEY ("online_payment_id") REFERENCES "public"."qr_online_payments"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "qr_refunds" ADD CONSTRAINT "qr_refunds_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "qr_refunds" ADD CONSTRAINT "qr_refunds_given_by_users_id_fk" FOREIGN KEY ("given_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "test"."qr_refunds" ADD CONSTRAINT "qr_refunds_order_id_qr_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "test"."qr_orders"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "test"."qr_refunds" ADD CONSTRAINT "qr_refunds_online_payment_id_qr_online_payments_id_fk" FOREIGN KEY ("online_payment_id") REFERENCES "test"."qr_online_payments"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "test"."qr_refunds" ADD CONSTRAINT "qr_refunds_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "test"."qr_refunds" ADD CONSTRAINT "qr_refunds_given_by_users_id_fk" FOREIGN KEY ("given_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "qr_refunds_payment_unique" ON "qr_refunds" USING btree ("razorpay_payment_id") WHERE "qr_refunds"."kind" <> 'cancelled';--> statement-breakpoint
CREATE INDEX "qr_refunds_open_idx" ON "qr_refunds" USING btree ("created_at") WHERE "qr_refunds"."given_at" IS NULL;--> statement-breakpoint
CREATE INDEX "qr_refunds_order_idx" ON "qr_refunds" USING btree ("order_id");--> statement-breakpoint
CREATE INDEX "qr_refunds_online_payment_idx" ON "qr_refunds" USING btree ("online_payment_id");--> statement-breakpoint
CREATE UNIQUE INDEX "qr_refunds_payment_unique" ON "test"."qr_refunds" USING btree ("razorpay_payment_id") WHERE "test"."qr_refunds"."kind" <> 'cancelled';--> statement-breakpoint
CREATE INDEX "qr_refunds_open_idx" ON "test"."qr_refunds" USING btree ("created_at") WHERE "test"."qr_refunds"."given_at" IS NULL;--> statement-breakpoint
CREATE INDEX "qr_refunds_order_idx" ON "test"."qr_refunds" USING btree ("order_id");--> statement-breakpoint
CREATE INDEX "qr_refunds_online_payment_idx" ON "test"."qr_refunds" USING btree ("online_payment_id");