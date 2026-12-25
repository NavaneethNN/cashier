CREATE TABLE IF NOT EXISTS "product_categories" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" varchar(60) NOT NULL,
	"display_order" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "category_id" uuid;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "category_order" integer;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "product_categories_name_unique" ON "product_categories" USING btree (lower("name"));--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "products" ADD CONSTRAINT "products_category_id_product_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."product_categories"("id") ON DELETE restrict ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "products_category_idx" ON "products" USING btree ("category_id","category_order");
--> statement-breakpoint
-- Seed: the Stock Closing Sheet's groups, with its products in the sheet's order (and the three
-- products counted but not on the sheet until now). Only products without a category are placed.
INSERT INTO "product_categories" ("name", "display_order") VALUES
  ('Bakery Items', 1),
  ('MRP Items', 2),
  ('Packing Items', 3),
  ('HD', 4)
ON CONFLICT DO NOTHING;--> statement-breakpoint
UPDATE "products" AS p
SET "category_id" = c."id", "category_order" = v.ord, "updated_at" = now()
FROM (VALUES
  ('Bakery Items', 'VEG PUFF', 1),
  ('Bakery Items', 'EGG PUFF', 2),
  ('Bakery Items', 'SAMOSA', 3),
  ('Bakery Items', 'LOUNGE VEGPUFF', 4),
  ('Bakery Items', 'PANEER PUFF', 5),
  ('Bakery Items', 'BROWINE', 6),
  ('Bakery Items', 'KOREAN CHEESE BUN', 7),
  ('MRP Items', 'COCONATA DRINK', 1),
  ('MRP Items', 'MONSTER ULTRA', 2),
  ('MRP Items', 'MONSTER', 3),
  ('MRP Items', 'ZERO COKE TIN', 4),
  ('MRP Items', 'TENDER COCUNUT', 5),
  ('MRP Items', 'THUMS UP TIN', 6),
  ('MRP Items', 'ZERO-1 PANNER ROSE', 7),
  ('MRP Items', 'ZERO-1 LEMON ROSE', 8),
  ('MRP Items', 'ZERO-1 JEERA ROSE', 9),
  ('MRP Items', 'SARAKKU MIX', 10),
  ('MRP Items', 'BANANA CHIP', 11),
  ('MRP Items', 'PEANUT KADLEAI', 12),
  ('MRP Items', 'VEDICA BISLERI', 13),
  ('MRP Items', 'MAAZA', 14),
  ('MRP Items', 'PULPY ORANGE', 15),
  ('Packing Items', 'MILKSHAKE CUP', 1),
  ('Packing Items', 'COFFEE CUP 250 ML', 2),
  ('Packing Items', 'PRINTED FRIES PLATE', 3),
  ('Packing Items', 'MOCKTAIL CUP', 4),
  ('Packing Items', 'PIZZA BOX', 5),
  ('Packing Items', 'PRINTED BURGER & S/W BOX', 6),
  ('Packing Items', 'MINI LOUNGE POPCORN', 7),
  ('Packing Items', 'PRINTED BOAT BOX', 8),
  ('Packing Items', '3 CP PLATE', 9),
  ('Packing Items', 'NEW SMALL POPCORN BOX', 10),
  ('Packing Items', 'NEW LARGE POPCORN BOX', 11),
  ('Packing Items', 'NEW REGULAR POPCORN BOX', 12),
  ('Packing Items', 'COFFEE 150', 13),
  ('Packing Items', 'CHATPLATE', 14),
  ('Packing Items', '900ML CUP', 15),
  ('Packing Items', '450ML COKE CUP', 16),
  ('Packing Items', '650ML COKE CUP', 17),
  ('Packing Items', '300ML COKE CUP', 18),
  ('Packing Items', 'ICE CUP', 19),
  ('Packing Items', 'PARATHA', 20),
  ('Packing Items', 'PIZZA BASE', 21),
  ('Packing Items', 'SANDWICH SLICE BREAD', 22),
  ('Packing Items', 'NEW BUN SPL', 23),
  ('Packing Items', 'NACHOSPACK', 24),
  ('HD', 'SWIGGY CONTAINER 500 ML', 1),
  ('HD', 'SWIGGY 750 ML CONTAINER', 2),
  ('HD', 'SWIGGY 100 ML CONTAINER', 3),
  ('HD', 'SWIGGY 350 ML PET BOTTEL', 4),
  ('HD', 'MEDIUM COVER', 5)
) AS v(category, product, ord)
JOIN "product_categories" c ON lower(c."name") = lower(v.category)
WHERE lower(regexp_replace(btrim(p."product_name"), '\s+', ' ', 'g')) = lower(v.product)
  AND p."category_id" IS NULL;
