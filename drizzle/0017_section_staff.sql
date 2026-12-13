CREATE TABLE "section_staff" (
	"section_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"added_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "section_staff_section_id_user_id_pk" PRIMARY KEY("section_id","user_id")
);
--> statement-breakpoint
ALTER TABLE "section_staff" ADD CONSTRAINT "section_staff_section_id_sections_id_fk" FOREIGN KEY ("section_id") REFERENCES "public"."sections"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "section_staff" ADD CONSTRAINT "section_staff_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "section_staff" ADD CONSTRAINT "section_staff_added_by_users_id_fk" FOREIGN KEY ("added_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "section_staff_user_idx" ON "section_staff" USING btree ("user_id");--> statement-breakpoint
-- Kitchen staff are now kept by the admin for every day (section_staff) instead of on the daily
-- duty sheets. Start the list with the people placed in the Kitchen on the most recent sheet (up to
-- today's business date, 4 AM IST cut-over) that had anyone there; the admin edits it from then on.
INSERT INTO "section_staff" ("section_id", "user_id")
SELECT DISTINCT k."id", u."id"
FROM "sections" k
JOIN "duty_allocations" a ON jsonb_typeof(a."data"->'teams'->(k."id"::text)) = 'array'
JOIN "users" u ON u."is_active" AND u."role" <> 'ADMIN' AND (a."data"->'teams'->(k."id"::text)) @> jsonb_build_array(u."id"::text)
WHERE k."slug" = 'kitchen'
  AND a."business_date" = (
    SELECT max(b."business_date") FROM "duty_allocations" b
    WHERE jsonb_typeof(b."data"->'teams'->(k."id"::text)) = 'array'
      AND jsonb_array_length(b."data"->'teams'->(k."id"::text)) > 0
      AND b."business_date" <= ((now() AT TIME ZONE 'Asia/Kolkata') - interval '4 hours')::date)
ON CONFLICT DO NOTHING;
