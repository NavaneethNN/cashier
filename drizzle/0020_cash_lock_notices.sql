-- Notices for staff whose cash the admin locked without their OK (Admin → Settings).
-- Each table is created whole in one statement, and every statement can run again safely
-- (the migrator runs them one by one, outside a transaction).
CREATE TABLE IF NOT EXISTS "cash_lock_notices" (
	"declaration_id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"locked_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"seen_at" timestamp with time zone,
	CONSTRAINT "cash_lock_notices_declaration_id_cash_declarations_id_fk" FOREIGN KEY ("declaration_id") REFERENCES "public"."cash_declarations"("id") ON DELETE cascade ON UPDATE no action,
	CONSTRAINT "cash_lock_notices_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action,
	CONSTRAINT "cash_lock_notices_locked_by_users_id_fk" FOREIGN KEY ("locked_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "test"."cash_lock_notices" (
	"declaration_id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"locked_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"seen_at" timestamp with time zone,
	CONSTRAINT "cash_lock_notices_declaration_id_cash_declarations_id_fk" FOREIGN KEY ("declaration_id") REFERENCES "test"."cash_declarations"("id") ON DELETE cascade ON UPDATE no action,
	CONSTRAINT "cash_lock_notices_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action,
	CONSTRAINT "cash_lock_notices_locked_by_users_id_fk" FOREIGN KEY ("locked_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "cash_lock_notices_user_idx" ON "cash_lock_notices" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "cash_lock_notices_user_idx" ON "test"."cash_lock_notices" USING btree ("user_id");
