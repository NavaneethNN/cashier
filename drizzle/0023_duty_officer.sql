-- Duty officers: the admin pages, signed in with a Staff ID and their own PIN. Additive; safe to re-run.
ALTER TYPE "public"."user_role" ADD VALUE IF NOT EXISTS 'DUTY_OFFICER' BEFORE 'TL';
