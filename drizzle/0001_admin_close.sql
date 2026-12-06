ALTER TABLE "stock_entries" ADD COLUMN "closed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "stock_entries" ADD COLUMN "closed_by" uuid;--> statement-breakpoint
ALTER TABLE "stock_entries" ADD CONSTRAINT "stock_entries_closed_by_users_id_fk" FOREIGN KEY ("closed_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_entries" ADD CONSTRAINT "stock_entries_closed_requires_completed" CHECK ("stock_entries"."closed_at" IS NULL OR "stock_entries"."status" = 'COMPLETED');