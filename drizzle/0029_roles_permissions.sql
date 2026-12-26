-- Roles become configurable (Admin → Roles): each role holds a permission per office area and
-- switches for the work itself. users.role_id decides access; users.role only marks the admin login.
-- Every statement can run again after an interrupted migration.
CREATE TABLE IF NOT EXISTS "roles" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"key" varchar(40),
	"name" varchar(40) NOT NULL,
	"is_super" boolean DEFAULT false NOT NULL,
	"permissions" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"on_roster" boolean DEFAULT false NOT NULL,
	"counts_stock" boolean DEFAULT false NOT NULL,
	"declares_cash" boolean DEFAULT false NOT NULL,
	"team_leader" boolean DEFAULT false NOT NULL,
	"locks_stock" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "roles_key_unique" UNIQUE("key"),
	CONSTRAINT "roles_floor_needs_roster" CHECK ("roles"."on_roster" OR NOT ("roles"."counts_stock" OR "roles"."team_leader"))
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "roles_name_unique" ON "roles" USING btree (lower("name"));--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "roles_single_super" ON "roles" USING btree ("is_super") WHERE "roles"."is_super";--> statement-breakpoint
-- The starting roles: exactly what each could do before.
INSERT INTO "roles" ("key", "name", "is_super", "permissions", "on_roster", "counts_stock", "declares_cash", "team_leader", "locks_stock") VALUES
  ('super_admin', 'Super admin', true, '{}', false, false, false, false, true),
  ('duty_officer', 'Duty officer', false, '{"roster":"EDIT","shifts":"EDIT","staff":"EDIT","products":"EDIT","sections":"EDIT","closing":"EDIT","opening":"EDIT","cash":"EDIT","activity":"READ","audit":"READ","test_mode":"EDIT","settings":"EDIT"}', false, false, true, false, true),
  ('tl', 'TL', false, '{}', true, true, true, true, false),
  ('cre', 'CRE', false, '{}', true, true, true, false, false),
  ('store', 'Store', false, '{"closing":"EDIT","opening":"EDIT"}', false, false, false, false, false)
ON CONFLICT DO NOTHING;--> statement-breakpoint
ALTER TABLE "sections" ADD COLUMN IF NOT EXISTS "counts_stock" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "sections" ADD COLUMN IF NOT EXISTS "declares_cash" boolean DEFAULT true NOT NULL;--> statement-breakpoint
UPDATE "sections" SET "counts_stock" = false WHERE "slug" = 'box-office';--> statement-breakpoint
UPDATE "sections" SET "declares_cash" = false WHERE "slug" = 'kitchen';--> statement-breakpoint
ALTER TABLE "users" ALTER COLUMN "role" SET DEFAULT 'ASSOCIATE';--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "role_id" uuid;--> statement-breakpoint
-- Keeps role_id right for writers that only know the old column (the version running until the new
-- one is deployed), and the username-and-password account always on the Super admin role.
CREATE OR REPLACE FUNCTION users_role_id_sync() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.role = 'ADMIN' THEN
    NEW.role_id := (SELECT r.id FROM public.roles r WHERE r.is_super);
  ELSIF NEW.role_id IS NULL
     OR (TG_OP = 'UPDATE' AND NEW.role IS DISTINCT FROM OLD.role AND NEW.role_id IS NOT DISTINCT FROM OLD.role_id) THEN
    NEW.role_id := (SELECT r.id FROM public.roles r WHERE r.key = CASE NEW.role::text
      WHEN 'DUTY_OFFICER' THEN 'duty_officer' WHEN 'TL' THEN 'tl' WHEN 'STORE' THEN 'store' ELSE 'cre' END);
  END IF;
  RETURN NEW;
END $$;--> statement-breakpoint
CREATE OR REPLACE TRIGGER users_role_id_sync BEFORE INSERT OR UPDATE OF role, role_id ON "users"
  FOR EACH ROW EXECUTE FUNCTION users_role_id_sync();--> statement-breakpoint
UPDATE "users" SET "role_id" = NULL WHERE "role_id" IS NULL;--> statement-breakpoint
ALTER TABLE "users" ALTER COLUMN "role_id" SET NOT NULL;--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "users" ADD CONSTRAINT "users_role_id_roles_id_fk" FOREIGN KEY ("role_id") REFERENCES "public"."roles"("id") ON DELETE restrict ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "users_role_id_idx" ON "users" USING btree ("role_id");
