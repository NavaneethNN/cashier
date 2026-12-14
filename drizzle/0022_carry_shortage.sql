-- Stock Closing: the sheet's "subtract the previous shift's shortage" checkbox (off by default).
-- Every statement can run again safely (the migrator runs them one by one, outside a transaction).
ALTER TABLE "closing_sheets" ADD COLUMN IF NOT EXISTS "carry_shortage" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "test"."closing_sheets" ADD COLUMN IF NOT EXISTS "carry_shortage" boolean DEFAULT false NOT NULL;
