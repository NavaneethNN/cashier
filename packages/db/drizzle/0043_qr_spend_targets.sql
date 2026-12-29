CREATE TABLE "qr_spend_targets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"screen_id" uuid NOT NULL,
	"scope" varchar(60) NOT NULL,
	"device" varchar(64) NOT NULL,
	"seat" varchar(4),
	"cart_paise" bigint NOT NULL,
	"target_paise" bigint NOT NULL,
	"reward_paise" bigint NOT NULL,
	"order_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "qr_spend_targets_amounts" CHECK ("qr_spend_targets"."cart_paise" > 0 AND "qr_spend_targets"."target_paise" > "qr_spend_targets"."cart_paise" AND "qr_spend_targets"."reward_paise" > 0)
);
--> statement-breakpoint
CREATE TABLE "test"."qr_spend_targets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"screen_id" uuid NOT NULL,
	"scope" varchar(60) NOT NULL,
	"device" varchar(64) NOT NULL,
	"seat" varchar(4),
	"cart_paise" bigint NOT NULL,
	"target_paise" bigint NOT NULL,
	"reward_paise" bigint NOT NULL,
	"order_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "qr_spend_targets_amounts" CHECK ("test"."qr_spend_targets"."cart_paise" > 0 AND "test"."qr_spend_targets"."target_paise" > "test"."qr_spend_targets"."cart_paise" AND "test"."qr_spend_targets"."reward_paise" > 0)
);
--> statement-breakpoint
ALTER TABLE "qr_orders" ADD COLUMN "discount_paise" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "test"."qr_orders" ADD COLUMN "discount_paise" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "qr_spend_targets" ADD CONSTRAINT "qr_spend_targets_screen_id_qr_screens_id_fk" FOREIGN KEY ("screen_id") REFERENCES "public"."qr_screens"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "qr_spend_targets" ADD CONSTRAINT "qr_spend_targets_order_id_qr_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."qr_orders"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "test"."qr_spend_targets" ADD CONSTRAINT "qr_spend_targets_screen_id_qr_screens_id_fk" FOREIGN KEY ("screen_id") REFERENCES "public"."qr_screens"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "test"."qr_spend_targets" ADD CONSTRAINT "qr_spend_targets_order_id_qr_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "test"."qr_orders"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "qr_spend_targets_device_unique" ON "qr_spend_targets" USING btree ("screen_id","scope","device");--> statement-breakpoint
CREATE INDEX "qr_spend_targets_seat_idx" ON "qr_spend_targets" USING btree ("screen_id","scope","seat");--> statement-breakpoint
CREATE INDEX "qr_spend_targets_order_idx" ON "qr_spend_targets" USING btree ("order_id");--> statement-breakpoint
CREATE UNIQUE INDEX "qr_spend_targets_device_unique" ON "test"."qr_spend_targets" USING btree ("screen_id","scope","device");--> statement-breakpoint
CREATE INDEX "qr_spend_targets_seat_idx" ON "test"."qr_spend_targets" USING btree ("screen_id","scope","seat");--> statement-breakpoint
CREATE INDEX "qr_spend_targets_order_idx" ON "test"."qr_spend_targets" USING btree ("order_id");--> statement-breakpoint
ALTER TABLE "qr_orders" ADD CONSTRAINT "qr_orders_discount_range" CHECK ("qr_orders"."discount_paise" >= 0 AND "qr_orders"."discount_paise" <= "qr_orders"."subtotal_paise");--> statement-breakpoint
ALTER TABLE "test"."qr_orders" ADD CONSTRAINT "qr_orders_discount_range" CHECK ("test"."qr_orders"."discount_paise" >= 0 AND "test"."qr_orders"."discount_paise" <= "test"."qr_orders"."subtotal_paise");--> statement-breakpoint
-- Spend targets: a QR order's payment is its subtotal less its money off (discount_paise). Same check
-- as 0041 otherwise: no QR order without a paid checkout for exactly what the guest paid.
CREATE OR REPLACE FUNCTION "qr_orders_paid_only"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  paid boolean := false;
BEGIN
  IF NEW.idempotency_key ~ '^pay-[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' AND NEW.paid_at IS NOT NULL AND NEW.payment_method = 'online' THEN
    EXECUTE format(
      'SELECT EXISTS (SELECT 1 FROM %I.qr_online_payments p WHERE p.id = $1 AND p.status = ''paid'' AND p.razorpay_payment_id IS NOT NULL AND p.amount_paise = $2 AND left(p.key_id, 9) = (SELECT left(s.key_id, 9) FROM public.qr_payment_settings s))',
      TG_TABLE_SCHEMA
    ) INTO paid USING substr(NEW.idempotency_key, 5)::uuid, NEW.subtotal_paise - NEW.discount_paise;
  END IF;
  IF NOT paid THEN
    RAISE EXCEPTION 'QR order % has no payment for its amount', NEW.id USING ERRCODE = 'KGL02';
  END IF;
  RETURN NEW;
END;
$$;
