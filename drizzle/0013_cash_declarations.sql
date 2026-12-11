CREATE TYPE "public"."cash_status" AS ENUM('SUBMITTED', 'EDIT_PENDING', 'LOCK_PENDING', 'LOCKED');--> statement-breakpoint
CREATE TABLE "cash_declaration_denominations" (
	"declaration_id" uuid NOT NULL,
	"denomination_paise" integer NOT NULL,
	"count" integer NOT NULL,
	CONSTRAINT "cash_declaration_denominations_declaration_id_denomination_paise_pk" PRIMARY KEY("declaration_id","denomination_paise"),
	CONSTRAINT "cash_denominations_allowed" CHECK ("cash_declaration_denominations"."denomination_paise" IN (50000, 20000, 10000, 5000, 2000, 1000, 1)),
	CONSTRAINT "cash_denominations_count_nonneg" CHECK ("cash_declaration_denominations"."count" >= 0)
);
--> statement-breakpoint
CREATE TABLE "cash_declarations" (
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
	CONSTRAINT "cash_declarations_cash_nonneg" CHECK ("cash_declarations"."cash_total_paise" >= 0),
	CONSTRAINT "cash_declarations_card_nonneg" CHECK ("cash_declarations"."card_total_paise" >= 0)
);
--> statement-breakpoint
CREATE TABLE "cash_reconciliations" (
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
	CONSTRAINT "cash_reconciliations_cash_nonneg" CHECK ("cash_reconciliations"."expected_cash_paise" IS NULL OR "cash_reconciliations"."expected_cash_paise" >= 0),
	CONSTRAINT "cash_reconciliations_card_nonneg" CHECK ("cash_reconciliations"."expected_card_paise" IS NULL OR "cash_reconciliations"."expected_card_paise" >= 0)
);
--> statement-breakpoint
CREATE TABLE "cash_requests" (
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
	CONSTRAINT "cash_requests_kind_check" CHECK ("cash_requests"."kind" IN ('EDIT', 'LOCK')),
	CONSTRAINT "cash_requests_status_check" CHECK ("cash_requests"."status" IN ('PENDING', 'APPROVED', 'CANCELLED'))
);
--> statement-breakpoint
ALTER TABLE "cash_declaration_denominations" ADD CONSTRAINT "cash_declaration_denominations_declaration_id_cash_declarations_id_fk" FOREIGN KEY ("declaration_id") REFERENCES "public"."cash_declarations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cash_declarations" ADD CONSTRAINT "cash_declarations_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cash_reconciliations" ADD CONSTRAINT "cash_reconciliations_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cash_reconciliations" ADD CONSTRAINT "cash_reconciliations_entered_by_users_id_fk" FOREIGN KEY ("entered_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cash_reconciliations" ADD CONSTRAINT "cash_reconciliations_locked_by_users_id_fk" FOREIGN KEY ("locked_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cash_requests" ADD CONSTRAINT "cash_requests_declaration_id_cash_declarations_id_fk" FOREIGN KEY ("declaration_id") REFERENCES "public"."cash_declarations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cash_requests" ADD CONSTRAINT "cash_requests_requested_by_users_id_fk" FOREIGN KEY ("requested_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "cash_declarations_user_date_unique" ON "cash_declarations" USING btree ("user_id","business_date");--> statement-breakpoint
CREATE INDEX "cash_declarations_date_idx" ON "cash_declarations" USING btree ("business_date");--> statement-breakpoint
CREATE INDEX "cash_requests_declaration_idx" ON "cash_requests" USING btree ("declaration_id");--> statement-breakpoint
CREATE UNIQUE INDEX "cash_requests_one_pending" ON "cash_requests" USING btree ("declaration_id") WHERE "cash_requests"."status" = 'PENDING';--> statement-breakpoint
-- Locked cash records are immutable, enforced here so no action, script or admin can change them.
-- Error code KGL01 = "cash record is locked".
CREATE FUNCTION "cash_declarations_guard"() RETURNS trigger LANGUAGE plpgsql AS $$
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
  IF OLD.status = 'LOCK_PENDING' AND (NEW.cash_total_paise <> OLD.cash_total_paise OR NEW.card_total_paise <> OLD.card_total_paise) THEN
    RAISE EXCEPTION 'cash declaration % is waiting for the lock OK; its figures cannot change', OLD.id USING ERRCODE = 'KGL01';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER "cash_declarations_guard" BEFORE UPDATE OR DELETE ON "cash_declarations"
  FOR EACH ROW EXECUTE FUNCTION "cash_declarations_guard"();
--> statement-breakpoint
CREATE FUNCTION "cash_lines_guard"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  parent uuid := CASE WHEN TG_OP = 'DELETE' THEN OLD.declaration_id ELSE NEW.declaration_id END;
  st "cash_status";
BEGIN
  SELECT status INTO st FROM "cash_declarations" WHERE id = parent;
  IF st IN ('LOCKED', 'LOCK_PENDING') OR (TG_OP = 'UPDATE' AND OLD.declaration_id <> NEW.declaration_id) THEN
    RAISE EXCEPTION 'cash declaration % is locked or waiting for the lock OK; its lines cannot change', parent USING ERRCODE = 'KGL01';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END $$;
--> statement-breakpoint
CREATE TRIGGER "cash_lines_guard" BEFORE INSERT OR UPDATE OR DELETE ON "cash_declaration_denominations"
  FOR EACH ROW EXECUTE FUNCTION "cash_lines_guard"();
--> statement-breakpoint
CREATE FUNCTION "cash_reconciliations_guard"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.locked_at IS NOT NULL OR NEW.locked_by IS NOT NULL THEN
      RAISE EXCEPTION 'a cash reconciliation cannot be created locked' USING ERRCODE = 'KGL01';
    END IF;
    RETURN NEW;
  END IF;
  IF OLD.locked_at IS NOT NULL THEN
    RAISE EXCEPTION 'cash reconciliation for % on % is locked and cannot be changed', OLD.user_id, OLD.business_date USING ERRCODE = 'KGL01';
  END IF;
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  IF NEW.locked_at IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM "cash_declarations" d
    WHERE d.user_id = NEW.user_id AND d.business_date = NEW.business_date AND d.status = 'LOCK_PENDING'
  ) THEN
    RAISE EXCEPTION 'cash reconciliation for % on % can only be locked with a pending lock request', NEW.user_id, NEW.business_date USING ERRCODE = 'KGL01';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER "cash_reconciliations_guard" BEFORE INSERT OR UPDATE OR DELETE ON "cash_reconciliations"
  FOR EACH ROW EXECUTE FUNCTION "cash_reconciliations_guard"();
--> statement-breakpoint
CREATE FUNCTION "cash_requests_guard"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  parent uuid := CASE WHEN TG_OP = 'DELETE' THEN OLD.declaration_id ELSE NEW.declaration_id END;
BEGIN
  IF EXISTS (SELECT 1 FROM "cash_declarations" WHERE id = parent AND status = 'LOCKED') THEN
    RAISE EXCEPTION 'cash declaration % is locked; its requests cannot change', parent USING ERRCODE = 'KGL01';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END $$;
--> statement-breakpoint
CREATE TRIGGER "cash_requests_guard" BEFORE INSERT OR UPDATE OR DELETE ON "cash_requests"
  FOR EACH ROW EXECUTE FUNCTION "cash_requests_guard"();
