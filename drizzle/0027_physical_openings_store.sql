-- Stock Closing: the store person's role, and each section's physical opening per date and shift.
-- Additive only. Each table is created whole in one statement, and every statement can run again
-- safely (the migrator runs them one by one, outside a transaction).
ALTER TYPE "public"."user_role" ADD VALUE IF NOT EXISTS 'STORE';--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "physical_openings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_date" date NOT NULL,
	"section_id" uuid NOT NULL,
	"shift" "shift" NOT NULL,
	"figures" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"entered_by" uuid,
	"entered_by_name" varchar(80),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "physical_openings_section_id_sections_id_fk" FOREIGN KEY ("section_id") REFERENCES "public"."sections"("id") ON DELETE restrict ON UPDATE no action,
	CONSTRAINT "physical_openings_entered_by_users_id_fk" FOREIGN KEY ("entered_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action,
	CONSTRAINT "physical_openings_shift_check" CHECK ("physical_openings"."shift" IN ('MORNING', 'EVENING'))
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "test"."physical_openings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_date" date NOT NULL,
	"section_id" uuid NOT NULL,
	"shift" "shift" NOT NULL,
	"figures" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"entered_by" uuid,
	"entered_by_name" varchar(80),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "physical_openings_section_id_sections_id_fk" FOREIGN KEY ("section_id") REFERENCES "public"."sections"("id") ON DELETE restrict ON UPDATE no action,
	CONSTRAINT "physical_openings_entered_by_users_id_fk" FOREIGN KEY ("entered_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action,
	CONSTRAINT "physical_openings_shift_check" CHECK ("test"."physical_openings"."shift" IN ('MORNING', 'EVENING'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "physical_openings_date_section_shift_unique" ON "physical_openings" USING btree ("business_date","section_id","shift");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "physical_openings_date_section_shift_unique" ON "test"."physical_openings" USING btree ("business_date","section_id","shift");
