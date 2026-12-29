CREATE TABLE "qr_upsells" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"strategy" varchar(30) DEFAULT 'upgrade' NOT NULL,
	"source_item_id" uuid NOT NULL,
	"source_size_id" uuid,
	"target_item_id" uuid NOT NULL,
	"target_size_id" uuid,
	"action" varchar(10) NOT NULL,
	"headline" varchar(60),
	"is_active" boolean DEFAULT true NOT NULL,
	"priority" integer DEFAULT 0 NOT NULL,
	"settings" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "qr_upsells_strategy" CHECK ("qr_upsells"."strategy" IN ('upgrade')),
	CONSTRAINT "qr_upsells_action" CHECK ("qr_upsells"."action" IN ('replace', 'add'))
);
--> statement-breakpoint
ALTER TABLE "qr_upsells" ADD CONSTRAINT "qr_upsells_source_item_id_qr_menu_items_id_fk" FOREIGN KEY ("source_item_id") REFERENCES "public"."qr_menu_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "qr_upsells" ADD CONSTRAINT "qr_upsells_source_size_id_qr_menu_item_sizes_id_fk" FOREIGN KEY ("source_size_id") REFERENCES "public"."qr_menu_item_sizes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "qr_upsells" ADD CONSTRAINT "qr_upsells_target_item_id_qr_menu_items_id_fk" FOREIGN KEY ("target_item_id") REFERENCES "public"."qr_menu_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "qr_upsells" ADD CONSTRAINT "qr_upsells_target_size_id_qr_menu_item_sizes_id_fk" FOREIGN KEY ("target_size_id") REFERENCES "public"."qr_menu_item_sizes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "qr_upsells" ADD CONSTRAINT "qr_upsells_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "qr_upsells_source_unique" ON "qr_upsells" USING btree ("strategy","source_item_id",coalesce("source_size_id", '00000000-0000-0000-0000-000000000000'::uuid));--> statement-breakpoint
CREATE INDEX "qr_upsells_source_idx" ON "qr_upsells" USING btree ("source_item_id");