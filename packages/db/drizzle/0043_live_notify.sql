-- Push updates for the QR order screens (packages/db/src/live.ts): every change to an order, a
-- cash refund, an Interval Mode or timer run or its KOT print, or the QR ordering setting tells
-- the open screens straight away, instead of them noticing on their next timed check. The message is only a nudge ("order:<id>" or "board"); each
-- screen then asks for its own data the usual way. NOTIFY is delivered when the change commits, and
-- identical messages in one transaction are sent once.
CREATE OR REPLACE FUNCTION public.kg_live_notify() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  rec record;
BEGIN
  IF TG_OP = 'DELETE' THEN
    rec := OLD;
  ELSE
    rec := NEW;
  END IF;
  IF TG_TABLE_NAME = 'qr_orders' THEN
    PERFORM pg_notify('kg_live', 'order:' || rec.id::text);
  ELSIF TG_TABLE_NAME = 'app_settings' THEN
    IF rec.key = 'qr_ordering' THEN
      PERFORM pg_notify('kg_live', 'board');
    END IF;
  ELSE
    PERFORM pg_notify('kg_live', 'board');
  END IF;
  RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE OR REPLACE TRIGGER qr_orders_live_notify AFTER INSERT OR UPDATE OR DELETE ON public.qr_orders FOR EACH ROW EXECUTE FUNCTION public.kg_live_notify();
--> statement-breakpoint
CREATE OR REPLACE TRIGGER qr_orders_live_notify AFTER INSERT OR UPDATE OR DELETE ON test.qr_orders FOR EACH ROW EXECUTE FUNCTION public.kg_live_notify();
--> statement-breakpoint
CREATE OR REPLACE TRIGGER qr_refunds_live_notify AFTER INSERT OR UPDATE OR DELETE ON public.qr_refunds FOR EACH ROW EXECUTE FUNCTION public.kg_live_notify();
--> statement-breakpoint
CREATE OR REPLACE TRIGGER qr_refunds_live_notify AFTER INSERT OR UPDATE OR DELETE ON test.qr_refunds FOR EACH ROW EXECUTE FUNCTION public.kg_live_notify();
--> statement-breakpoint
CREATE OR REPLACE TRIGGER qr_batch_runs_live_notify AFTER INSERT OR UPDATE OR DELETE ON public.qr_batch_runs FOR EACH ROW EXECUTE FUNCTION public.kg_live_notify();
--> statement-breakpoint
CREATE OR REPLACE TRIGGER qr_batch_prints_live_notify AFTER INSERT OR UPDATE OR DELETE ON public.qr_batch_prints FOR EACH ROW EXECUTE FUNCTION public.kg_live_notify();
--> statement-breakpoint
CREATE OR REPLACE TRIGGER qr_batch_runs_live_notify AFTER INSERT OR UPDATE OR DELETE ON test.qr_batch_runs FOR EACH ROW EXECUTE FUNCTION public.kg_live_notify();
--> statement-breakpoint
CREATE OR REPLACE TRIGGER qr_batch_prints_live_notify AFTER INSERT OR UPDATE OR DELETE ON test.qr_batch_prints FOR EACH ROW EXECUTE FUNCTION public.kg_live_notify();
--> statement-breakpoint
CREATE OR REPLACE TRIGGER app_settings_live_notify AFTER INSERT OR UPDATE OR DELETE ON public.app_settings FOR EACH ROW EXECUTE FUNCTION public.kg_live_notify();
