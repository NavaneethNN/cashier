-- Teams are now set per day on the daily roster. Keep any permanent teams as today's teams before dropping them.
INSERT INTO "staff_day_teams" ("business_date", "user_id", "section_id")
SELECT (now() AT TIME ZONE 'Asia/Kolkata')::date, "user_id", "section_id" FROM "staff_teams"
ON CONFLICT DO NOTHING;--> statement-breakpoint
DROP TABLE "staff_teams" CASCADE;
