CREATE TYPE "public"."shift" AS ENUM('MORNING', 'MID', 'EVENING');--> statement-breakpoint
CREATE TABLE "staff_shifts" (
	"business_date" date NOT NULL,
	"user_id" uuid NOT NULL,
	"shift" "shift" NOT NULL,
	"updated_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "staff_shifts_business_date_user_id_pk" PRIMARY KEY("business_date","user_id")
);
--> statement-breakpoint
CREATE TABLE "staff_teams" (
	"user_id" uuid NOT NULL,
	"section_id" uuid NOT NULL,
	CONSTRAINT "staff_teams_user_id_section_id_pk" PRIMARY KEY("user_id","section_id")
);
--> statement-breakpoint
ALTER TABLE "staff_shifts" ADD CONSTRAINT "staff_shifts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_shifts" ADD CONSTRAINT "staff_shifts_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_teams" ADD CONSTRAINT "staff_teams_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_teams" ADD CONSTRAINT "staff_teams_section_id_sections_id_fk" FOREIGN KEY ("section_id") REFERENCES "public"."sections"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "staff_teams_section_idx" ON "staff_teams" USING btree ("section_id");--> statement-breakpoint
-- Each day now has one sheet per team (Lobby, Gold). Existing sheets are the Lobby's
-- (the section their show table was for, else the section with slug 'lobby').
ALTER TABLE "duty_allocations" ADD COLUMN "section_id" uuid;--> statement-breakpoint
UPDATE "duty_allocations" a SET "section_id" = COALESCE(
	(SELECT s.id FROM "sections" s WHERE s.id::text = a.data->'grid'->>'sectionId'),
	(SELECT s.id FROM "sections" s WHERE s.slug = 'lobby')
);--> statement-breakpoint
DELETE FROM "duty_allocations" WHERE "section_id" IS NULL;--> statement-breakpoint
ALTER TABLE "duty_allocations" ALTER COLUMN "section_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "duty_allocations" DROP CONSTRAINT "duty_allocations_pkey";--> statement-breakpoint
ALTER TABLE "duty_allocations" ADD CONSTRAINT "duty_allocations_business_date_section_id_pk" PRIMARY KEY("business_date","section_id");--> statement-breakpoint
ALTER TABLE "duty_allocations" ADD CONSTRAINT "duty_allocations_section_id_sections_id_fk" FOREIGN KEY ("section_id") REFERENCES "public"."sections"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "section_assignments" ADD COLUMN "sheet_id" uuid;--> statement-breakpoint
UPDATE "section_assignments" sa SET "sheet_id" = COALESCE(
	(SELECT a.section_id FROM "duty_allocations" a WHERE a.business_date = sa.business_date LIMIT 1),
	(SELECT s.id FROM "sections" s WHERE s.slug = 'lobby')
);--> statement-breakpoint
DELETE FROM "section_assignments" WHERE "sheet_id" IS NULL;--> statement-breakpoint
ALTER TABLE "section_assignments" ALTER COLUMN "sheet_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "section_assignments" DROP CONSTRAINT "section_assignments_business_date_section_id_user_id_pk";--> statement-breakpoint
ALTER TABLE "section_assignments" ADD CONSTRAINT "section_assignments_business_date_sheet_id_section_id_user_id_pk" PRIMARY KEY("business_date","sheet_id","section_id","user_id");--> statement-breakpoint
ALTER TABLE "section_assignments" ADD CONSTRAINT "section_assignments_sheet_id_sections_id_fk" FOREIGN KEY ("sheet_id") REFERENCES "public"."sections"("id") ON DELETE cascade ON UPDATE no action;
