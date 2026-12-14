-- Change cash: a Morning / Mid person hands change to an Evening person when closing their cash.
-- Each table is created whole in one statement, and every statement can run again safely
-- (the migrator runs them one by one, outside a transaction).
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "cash_handovers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"declaration_id" uuid NOT NULL,
	"business_date" date NOT NULL,
	"from_user_id" uuid NOT NULL,
	"to_user_id" uuid NOT NULL,
	"amount_paise" bigint NOT NULL,
	"status" varchar(10) DEFAULT 'PENDING' NOT NULL,
	"reject_note" varchar(300),
	"returned_paise" bigint,
	"admin_note" varchar(300),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"responded_at" timestamp with time zone,
	"returned_at" timestamp with time zone,
	"confirmed_at" timestamp with time zone,
	"confirmed_by" uuid,
	"giver_seen_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cash_handovers_amount_pos" CHECK ("amount_paise" > 0),
	CONSTRAINT "cash_handovers_not_self" CHECK ("from_user_id" <> "to_user_id"),
	CONSTRAINT "cash_handovers_status_check" CHECK ("status" IN ('PENDING', 'ACCEPTED', 'REJECTED', 'RETURNED', 'CONFIRMED')),
	CONSTRAINT "cash_handovers_declaration_id_cash_declarations_id_fk" FOREIGN KEY ("declaration_id") REFERENCES "public"."cash_declarations"("id") ON DELETE cascade ON UPDATE no action,
	CONSTRAINT "cash_handovers_from_user_id_users_id_fk" FOREIGN KEY ("from_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action,
	CONSTRAINT "cash_handovers_to_user_id_users_id_fk" FOREIGN KEY ("to_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action,
	CONSTRAINT "cash_handovers_confirmed_by_users_id_fk" FOREIGN KEY ("confirmed_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "test"."cash_handovers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"declaration_id" uuid NOT NULL,
	"business_date" date NOT NULL,
	"from_user_id" uuid NOT NULL,
	"to_user_id" uuid NOT NULL,
	"amount_paise" bigint NOT NULL,
	"status" varchar(10) DEFAULT 'PENDING' NOT NULL,
	"reject_note" varchar(300),
	"returned_paise" bigint,
	"admin_note" varchar(300),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"responded_at" timestamp with time zone,
	"returned_at" timestamp with time zone,
	"confirmed_at" timestamp with time zone,
	"confirmed_by" uuid,
	"giver_seen_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cash_handovers_amount_pos" CHECK ("amount_paise" > 0),
	CONSTRAINT "cash_handovers_not_self" CHECK ("from_user_id" <> "to_user_id"),
	CONSTRAINT "cash_handovers_status_check" CHECK ("status" IN ('PENDING', 'ACCEPTED', 'REJECTED', 'RETURNED', 'CONFIRMED')),
	CONSTRAINT "cash_handovers_declaration_id_cash_declarations_id_fk" FOREIGN KEY ("declaration_id") REFERENCES "test"."cash_declarations"("id") ON DELETE cascade ON UPDATE no action,
	CONSTRAINT "cash_handovers_from_user_id_users_id_fk" FOREIGN KEY ("from_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action,
	CONSTRAINT "cash_handovers_to_user_id_users_id_fk" FOREIGN KEY ("to_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action,
	CONSTRAINT "cash_handovers_confirmed_by_users_id_fk" FOREIGN KEY ("confirmed_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action
);
--> statement-breakpoint
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'cash_declarations_change_nonneg' AND conrelid = 'cash_declarations'::regclass) THEN
    ALTER TABLE "cash_declarations" ADD COLUMN IF NOT EXISTS "change_out_paise" bigint DEFAULT 0 NOT NULL,
      ADD CONSTRAINT "cash_declarations_change_nonneg" CHECK ("change_out_paise" >= 0 AND "change_out_paise" <= "cash_total_paise");
  END IF;
END $$;
--> statement-breakpoint
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'cash_declarations_change_nonneg' AND conrelid = 'test.cash_declarations'::regclass) THEN
    ALTER TABLE "test"."cash_declarations" ADD COLUMN IF NOT EXISTS "change_out_paise" bigint DEFAULT 0 NOT NULL,
      ADD CONSTRAINT "cash_declarations_change_nonneg" CHECK ("change_out_paise" >= 0 AND "change_out_paise" <= "cash_total_paise");
  END IF;
END $$;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "cash_handovers_one_active" ON "cash_handovers" USING btree ("from_user_id","business_date") WHERE "status" <> 'REJECTED';
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "cash_handovers_to_idx" ON "cash_handovers" USING btree ("to_user_id","business_date");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "cash_handovers_date_idx" ON "cash_handovers" USING btree ("business_date");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "cash_handovers_one_active" ON "test"."cash_handovers" USING btree ("from_user_id","business_date") WHERE "status" <> 'REJECTED';
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "cash_handovers_to_idx" ON "test"."cash_handovers" USING btree ("to_user_id","business_date");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "cash_handovers_date_idx" ON "test"."cash_handovers" USING btree ("business_date");
--> statement-breakpoint
-- The lock guard (0013) also keeps the change cash fixed once a lock is pending or done.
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
      OR NEW.change_out_paise <> OLD.change_out_paise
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
    OR NEW.change_out_paise <> OLD.change_out_paise) THEN
    RAISE EXCEPTION 'cash declaration % is waiting for the lock OK; its figures cannot change', OLD.id USING ERRCODE = 'KGL01';
  END IF;
  RETURN NEW;
END $$;
