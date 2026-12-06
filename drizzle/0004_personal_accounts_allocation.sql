CREATE TABLE "duty_allocations" (
	"business_date" date PRIMARY KEY NOT NULL,
	"data" jsonb NOT NULL,
	"updated_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "section_assignments" (
	"business_date" date NOT NULL,
	"section_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	CONSTRAINT "section_assignments_business_date_section_id_user_id_pk" PRIMARY KEY("business_date","section_id","user_id")
);
--> statement-breakpoint
ALTER TABLE "users" DROP CONSTRAINT "users_role_section_check";--> statement-breakpoint
ALTER TABLE "users" DROP CONSTRAINT "users_section_id_sections_id_fk";
--> statement-breakpoint
-- Shared section accounts are replaced by personal staff accounts (Staff ID + PIN).
DELETE FROM "users" WHERE "role" = 'STAFF';--> statement-breakpoint
ALTER TABLE "users" ALTER COLUMN "role" SET DATA TYPE text;--> statement-breakpoint
DROP TYPE "public"."user_role";--> statement-breakpoint
CREATE TYPE "public"."user_role" AS ENUM('ADMIN', 'TL', 'ASSOCIATE');--> statement-breakpoint
ALTER TABLE "users" ALTER COLUMN "role" SET DATA TYPE "public"."user_role" USING "role"::"public"."user_role";--> statement-breakpoint
DROP INDEX "users_section_id_unique";--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "full_name" varchar(80) NOT NULL DEFAULT 'Administrator';--> statement-breakpoint
ALTER TABLE "users" ALTER COLUMN "full_name" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "duty_allocations" ADD CONSTRAINT "duty_allocations_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "section_assignments" ADD CONSTRAINT "section_assignments_section_id_sections_id_fk" FOREIGN KEY ("section_id") REFERENCES "public"."sections"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "section_assignments" ADD CONSTRAINT "section_assignments_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "section_assignments_user_idx" ON "section_assignments" USING btree ("user_id","business_date");--> statement-breakpoint
CREATE UNIQUE INDEX "users_single_admin" ON "users" USING btree ("role") WHERE "users"."role" = 'ADMIN';--> statement-breakpoint
ALTER TABLE "users" DROP COLUMN "section_id";--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_staff_id_format" CHECK ("users"."role" = 'ADMIN' OR "users"."username" ~ '^[0-9]{4}$');