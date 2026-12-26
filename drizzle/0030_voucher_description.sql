-- Voucher photos can be turned off (Admin → Settings → Voucher photo): a voucher then has a
-- description instead of a photo. The photo code stays; photos come back when the setting is on.
-- Every statement can run again after an interrupted migration. Nothing existing changes:
-- every voucher so far has a photo.
ALTER TABLE "cash_vouchers" ALTER COLUMN "photo_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "test"."cash_vouchers" ALTER COLUMN "photo_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "cash_vouchers" ADD COLUMN IF NOT EXISTS "description" varchar(120);--> statement-breakpoint
ALTER TABLE "test"."cash_vouchers" ADD COLUMN IF NOT EXISTS "description" varchar(120);--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "cash_vouchers" ADD CONSTRAINT "cash_vouchers_photo_or_description" CHECK ("cash_vouchers"."photo_id" IS NOT NULL OR "cash_vouchers"."description" IS NOT NULL);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "test"."cash_vouchers" ADD CONSTRAINT "cash_vouchers_photo_or_description" CHECK ("test"."cash_vouchers"."photo_id" IS NOT NULL OR "test"."cash_vouchers"."description" IS NOT NULL);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
