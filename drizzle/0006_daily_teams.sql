CREATE TABLE "staff_day_teams" (
	"business_date" date NOT NULL,
	"user_id" uuid NOT NULL,
	"section_id" uuid NOT NULL,
	CONSTRAINT "staff_day_teams_business_date_user_id_section_id_pk" PRIMARY KEY("business_date","user_id","section_id")
);
--> statement-breakpoint
ALTER TABLE "staff_day_teams" ADD CONSTRAINT "staff_day_teams_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_day_teams" ADD CONSTRAINT "staff_day_teams_section_id_sections_id_fk" FOREIGN KEY ("section_id") REFERENCES "public"."sections"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "staff_day_teams_date_section_idx" ON "staff_day_teams" USING btree ("business_date","section_id");