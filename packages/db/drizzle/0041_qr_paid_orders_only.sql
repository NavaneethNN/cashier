CREATE UNIQUE INDEX "qr_online_payments_rzp_payment_unique" ON "qr_online_payments" USING btree ("razorpay_payment_id");--> statement-breakpoint
CREATE UNIQUE INDEX "qr_online_payments_rzp_payment_unique" ON "test"."qr_online_payments" USING btree ("razorpay_payment_id");--> statement-breakpoint
-- No QR order without its payment, whatever code (or person) saves it: `idempotency_key` must name a
-- checkout that is paid, for the order's exact amount, with the same kind of Razorpay key as the saved
-- ones. Test payments take no real money: they count while test keys are saved, and stop by themselves
-- once live keys are. Orders made before this stay as they are.
CREATE OR REPLACE FUNCTION "qr_orders_paid_only"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  paid boolean := false;
BEGIN
  IF NEW.idempotency_key ~ '^pay-[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' AND NEW.paid_at IS NOT NULL AND NEW.payment_method = 'online' THEN
    EXECUTE format(
      'SELECT EXISTS (SELECT 1 FROM %I.qr_online_payments p WHERE p.id = $1 AND p.status = ''paid'' AND p.razorpay_payment_id IS NOT NULL AND p.amount_paise = $2 AND left(p.key_id, 9) = (SELECT left(s.key_id, 9) FROM public.qr_payment_settings s))',
      TG_TABLE_SCHEMA
    ) INTO paid USING substr(NEW.idempotency_key, 5)::uuid, NEW.subtotal_paise;
  END IF;
  IF NOT paid THEN
    RAISE EXCEPTION 'QR order % has no payment for its amount', NEW.id USING ERRCODE = 'KGL02';
  END IF;
  RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE TRIGGER "qr_orders_paid_only" BEFORE INSERT ON "qr_orders" FOR EACH ROW EXECUTE FUNCTION "qr_orders_paid_only"();--> statement-breakpoint
CREATE TRIGGER "qr_orders_paid_only" BEFORE INSERT ON "test"."qr_orders" FOR EACH ROW EXECUTE FUNCTION "public"."qr_orders_paid_only"();
