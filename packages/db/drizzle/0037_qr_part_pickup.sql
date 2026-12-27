ALTER TABLE "qr_order_parts" ADD COLUMN "picked_up_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "qr_order_parts" ADD COLUMN "picked_up_by" uuid;--> statement-breakpoint
ALTER TABLE "test"."qr_order_parts" ADD COLUMN "picked_up_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "test"."qr_order_parts" ADD COLUMN "picked_up_by" uuid;--> statement-breakpoint
ALTER TABLE "qr_order_parts" ADD CONSTRAINT "qr_order_parts_picked_up_by_users_id_fk" FOREIGN KEY ("picked_up_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "test"."qr_order_parts" ADD CONSTRAINT "qr_order_parts_picked_up_by_users_id_fk" FOREIGN KEY ("picked_up_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;