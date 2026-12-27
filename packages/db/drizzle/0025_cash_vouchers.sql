-- Vouchers: a staff member enters vouchers taken instead of cash, each with a live camera photo.
-- The amount is part of their cash total (notes + coins + change cash + vouchers) until a duty
-- officer or the admin rejects it. Every statement can run again safely (the migrator runs them
-- one by one, outside a transaction). Additive only: no existing row changes (voucher_paise = 0).
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "cash_voucher_photos" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"uploaded_by" uuid NOT NULL,
	"mime" varchar(40) NOT NULL,
	"bytes" integer NOT NULL,
	"width" integer,
	"height" integer,
	"data" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cash_voucher_photos_bytes" CHECK ("bytes" > 0 AND "bytes" <= 1048576),
	CONSTRAINT "cash_voucher_photos_uploaded_by_users_id_fk" FOREIGN KEY ("uploaded_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "cash_vouchers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"declaration_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"business_date" date NOT NULL,
	"amount_paise" bigint NOT NULL,
	"photo_id" uuid NOT NULL,
	"previous_photo_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"status" varchar(10) DEFAULT 'PENDING' NOT NULL,
	"note" varchar(300),
	"verified_by" uuid,
	"verified_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cash_vouchers_amount_pos" CHECK ("amount_paise" > 0),
	CONSTRAINT "cash_vouchers_status_check" CHECK ("status" IN ('PENDING', 'VERIFIED', 'REJECTED')),
	CONSTRAINT "cash_vouchers_declaration_id_cash_declarations_id_fk" FOREIGN KEY ("declaration_id") REFERENCES "public"."cash_declarations"("id") ON DELETE cascade ON UPDATE no action,
	CONSTRAINT "cash_vouchers_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action,
	CONSTRAINT "cash_vouchers_photo_id_cash_voucher_photos_id_fk" FOREIGN KEY ("photo_id") REFERENCES "public"."cash_voucher_photos"("id") ON DELETE restrict ON UPDATE no action,
	CONSTRAINT "cash_vouchers_verified_by_users_id_fk" FOREIGN KEY ("verified_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "cash_voucher_photos_uploader_idx" ON "cash_voucher_photos" USING btree ("uploaded_by","created_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "cash_vouchers_declaration_idx" ON "cash_vouchers" USING btree ("declaration_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "cash_vouchers_date_idx" ON "cash_vouchers" USING btree ("business_date");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "cash_vouchers_photo_unique" ON "cash_vouchers" USING btree ("photo_id");
--> statement-breakpoint
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'cash_declarations_voucher_nonneg' AND conrelid = 'public.cash_declarations'::regclass) THEN
    ALTER TABLE "cash_declarations" ADD COLUMN IF NOT EXISTS "voucher_paise" bigint DEFAULT 0 NOT NULL,
      ADD CONSTRAINT "cash_declarations_voucher_nonneg" CHECK ("voucher_paise" >= 0 AND "change_out_paise" + "voucher_paise" <= "cash_total_paise");
  END IF;
END $$;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "test"."cash_voucher_photos" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"uploaded_by" uuid NOT NULL,
	"mime" varchar(40) NOT NULL,
	"bytes" integer NOT NULL,
	"width" integer,
	"height" integer,
	"data" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cash_voucher_photos_bytes" CHECK ("bytes" > 0 AND "bytes" <= 1048576),
	CONSTRAINT "cash_voucher_photos_uploaded_by_users_id_fk" FOREIGN KEY ("uploaded_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "test"."cash_vouchers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"declaration_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"business_date" date NOT NULL,
	"amount_paise" bigint NOT NULL,
	"photo_id" uuid NOT NULL,
	"previous_photo_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"status" varchar(10) DEFAULT 'PENDING' NOT NULL,
	"note" varchar(300),
	"verified_by" uuid,
	"verified_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cash_vouchers_amount_pos" CHECK ("amount_paise" > 0),
	CONSTRAINT "cash_vouchers_status_check" CHECK ("status" IN ('PENDING', 'VERIFIED', 'REJECTED')),
	CONSTRAINT "cash_vouchers_declaration_id_cash_declarations_id_fk" FOREIGN KEY ("declaration_id") REFERENCES "test"."cash_declarations"("id") ON DELETE cascade ON UPDATE no action,
	CONSTRAINT "cash_vouchers_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action,
	CONSTRAINT "cash_vouchers_photo_id_cash_voucher_photos_id_fk" FOREIGN KEY ("photo_id") REFERENCES "test"."cash_voucher_photos"("id") ON DELETE restrict ON UPDATE no action,
	CONSTRAINT "cash_vouchers_verified_by_users_id_fk" FOREIGN KEY ("verified_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "cash_voucher_photos_uploader_idx" ON "test"."cash_voucher_photos" USING btree ("uploaded_by","created_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "cash_vouchers_declaration_idx" ON "test"."cash_vouchers" USING btree ("declaration_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "cash_vouchers_date_idx" ON "test"."cash_vouchers" USING btree ("business_date");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "cash_vouchers_photo_unique" ON "test"."cash_vouchers" USING btree ("photo_id");
--> statement-breakpoint
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'cash_declarations_voucher_nonneg' AND conrelid = 'test.cash_declarations'::regclass) THEN
    ALTER TABLE "test"."cash_declarations" ADD COLUMN IF NOT EXISTS "voucher_paise" bigint DEFAULT 0 NOT NULL,
      ADD CONSTRAINT "cash_declarations_voucher_nonneg" CHECK ("voucher_paise" >= 0 AND "change_out_paise" + "voucher_paise" <= "cash_total_paise");
  END IF;
END $$;
--> statement-breakpoint
-- The lock guard (0013, 0021) also keeps the voucher amount fixed once a lock is pending or done.
CREATE OR REPLACE FUNCTION "cash_declarations_guard"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status = 'LOCKED' THEN
    RAISE EXCEPTION 'cash declaration % is locked and cannot be changed', OLD.id USING ERRCODE = 'KGL01';
  END IF;
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  IF NEW.status = 'LOCKED' THEN
    -- The only way in: from LOCK_PENDING, figures unchanged, the reconciliation already locked.
    IF OLD.status <> 'LOCK_PENDING' OR NEW.cash_total_paise <> OLD.cash_total_paise OR NEW.card_total_paise <> OLD.card_total_paise
      OR NEW.change_out_paise <> OLD.change_out_paise OR NEW.voucher_paise <> OLD.voucher_paise
      OR NEW.user_id <> OLD.user_id OR NEW.business_date <> OLD.business_date THEN
      RAISE EXCEPTION 'cash declaration % can only be locked from a pending lock request, unchanged', OLD.id USING ERRCODE = 'KGL01';
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM "cash_reconciliations" r
      WHERE r.user_id = NEW.user_id AND r.business_date = NEW.business_date
        AND r.locked_at IS NOT NULL AND r.expected_cash_paise IS NOT NULL AND r.expected_card_paise IS NOT NULL
        AND r.overall_diff_paise IS NOT NULL
    ) THEN
      RAISE EXCEPTION 'cash declaration % has no locked reconciliation', OLD.id USING ERRCODE = 'KGL01';
    END IF;
  END IF;
  IF OLD.status = 'LOCK_PENDING' AND (NEW.cash_total_paise <> OLD.cash_total_paise OR NEW.card_total_paise <> OLD.card_total_paise
    OR NEW.change_out_paise <> OLD.change_out_paise OR NEW.voucher_paise <> OLD.voucher_paise) THEN
    RAISE EXCEPTION 'cash declaration % is waiting for the lock OK; its figures cannot change', OLD.id USING ERRCODE = 'KGL01';
  END IF;
  RETURN NEW;
END $$;
