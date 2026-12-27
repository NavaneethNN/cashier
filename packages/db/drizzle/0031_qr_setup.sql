-- QR ordering setup (Admin → QR menu, Admin → Screens and shows): the guest menu with its
-- Vista product links, screens with their QR tokens and seat layouts, and daily shows.
-- Additive only: new tables, nothing existing changes. QR ordering stays off until it is
-- turned on in Admin → Settings, and no role opens the new pages until a super admin gives it.
CREATE TABLE "qr_categories" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" varchar(60) NOT NULL,
	"display_order" integer NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "qr_menu_item_products" (
	"menu_item_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"quantity" numeric(12, 3) NOT NULL,
	CONSTRAINT "qr_menu_item_products_menu_item_id_product_id_pk" PRIMARY KEY("menu_item_id","product_id"),
	CONSTRAINT "qr_menu_item_products_quantity_positive" CHECK ("qr_menu_item_products"."quantity" > 0)
);
--> statement-breakpoint
CREATE TABLE "qr_menu_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"category_id" uuid NOT NULL,
	"name" varchar(80) NOT NULL,
	"description" varchar(200),
	"price_paise" bigint NOT NULL,
	"is_veg" boolean DEFAULT true NOT NULL,
	"is_available" boolean DEFAULT true NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"display_order" integer NOT NULL,
	"prep_section_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "qr_menu_items_price_range" CHECK ("qr_menu_items"."price_paise" >= 0 AND "qr_menu_items"."price_paise" <= 10000000)
);
--> statement-breakpoint
CREATE TABLE "qr_screens" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" varchar(40) NOT NULL,
	"token" varchar(32) NOT NULL,
	"seat_rows" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"serve_section_id" uuid,
	"display_order" integer NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "qr_screens_token_unique" UNIQUE("token")
);
--> statement-breakpoint
CREATE TABLE "qr_shows" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"screen_id" uuid NOT NULL,
	"business_date" date NOT NULL,
	"title" varchar(80) NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"interval_at" timestamp with time zone,
	"ends_at" timestamp with time zone NOT NULL,
	"is_cancelled" boolean DEFAULT false NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "qr_shows_times_order" CHECK ("qr_shows"."ends_at" > "qr_shows"."starts_at" AND ("qr_shows"."interval_at" IS NULL OR ("qr_shows"."interval_at" > "qr_shows"."starts_at" AND "qr_shows"."interval_at" < "qr_shows"."ends_at")))
);
--> statement-breakpoint
ALTER TABLE "qr_menu_item_products" ADD CONSTRAINT "qr_menu_item_products_menu_item_id_qr_menu_items_id_fk" FOREIGN KEY ("menu_item_id") REFERENCES "public"."qr_menu_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "qr_menu_item_products" ADD CONSTRAINT "qr_menu_item_products_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "qr_menu_items" ADD CONSTRAINT "qr_menu_items_category_id_qr_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."qr_categories"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "qr_menu_items" ADD CONSTRAINT "qr_menu_items_prep_section_id_sections_id_fk" FOREIGN KEY ("prep_section_id") REFERENCES "public"."sections"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "qr_screens" ADD CONSTRAINT "qr_screens_serve_section_id_sections_id_fk" FOREIGN KEY ("serve_section_id") REFERENCES "public"."sections"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "qr_shows" ADD CONSTRAINT "qr_shows_screen_id_qr_screens_id_fk" FOREIGN KEY ("screen_id") REFERENCES "public"."qr_screens"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "qr_shows" ADD CONSTRAINT "qr_shows_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "qr_categories_name_unique" ON "qr_categories" USING btree (lower("name"));--> statement-breakpoint
CREATE INDEX "qr_menu_item_products_product_idx" ON "qr_menu_item_products" USING btree ("product_id");--> statement-breakpoint
CREATE UNIQUE INDEX "qr_menu_items_name_unique" ON "qr_menu_items" USING btree (lower("name"));--> statement-breakpoint
CREATE INDEX "qr_menu_items_category_idx" ON "qr_menu_items" USING btree ("category_id","display_order");--> statement-breakpoint
CREATE UNIQUE INDEX "qr_screens_name_unique" ON "qr_screens" USING btree (lower("name"));--> statement-breakpoint
CREATE INDEX "qr_shows_date_screen_idx" ON "qr_shows" USING btree ("business_date","screen_id","starts_at");--> statement-breakpoint
CREATE UNIQUE INDEX "qr_shows_screen_start_unique" ON "qr_shows" USING btree ("screen_id","starts_at");