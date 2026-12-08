import { requireEnv } from "./env";
import { neon } from "@neondatabase/serverless";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/neon-http";
import * as schema from "../src/db/schema";

/**
 * The products of the Vista "Stock Closing Sheet", in sheet order (Sl. No 1–43).
 * Names are exactly as printed on the sheet, so a downloaded sheet can be matched row by row.
 */
const VISTA_PRODUCTS: { name: string; unit: string }[] = [
  // Bakery Items
  { name: "VEG PUFF", unit: "Pieces" },
  { name: "EGG PUFF", unit: "Pieces" },
  { name: "SAMOSA", unit: "Pieces" },
  { name: "LOUNGE VEGPUFF", unit: "Pieces" },
  { name: "PANEER PUFF", unit: "Pieces" },
  { name: "BROWINE", unit: "Pieces" },
  // MRP Items
  { name: "COCONATA DRINK", unit: "Bottles" },
  { name: "MONSTER ULTRA", unit: "Tins" },
  { name: "MONSTER", unit: "Tins" },
  { name: "ZERO COKE TIN", unit: "Tins" },
  { name: "TENDER COCUNUT", unit: "Pieces" },
  { name: "THUMS UP TIN", unit: "Tins" },
  { name: "ZERO-1 PANNER ROSE", unit: "Bottles" },
  { name: "ZERO-1 LEMON ROSE", unit: "Bottles" },
  { name: "ZERO-1 JEERA ROSE", unit: "Bottles" },
  { name: "SARAKKU MIX", unit: "Packets" },
  { name: "BANANA CHIP", unit: "Packets" },
  { name: "PEANUT KADLEAI", unit: "Packets" },
  { name: "VEDICA BISLERI", unit: "Bottles" },
  // Packing Items
  { name: "MILKSHAKE CUP", unit: "Pieces" },
  { name: "COFFEE CUP 250 ML", unit: "Pieces" },
  { name: "PRINTED FRIES PLATE", unit: "Pieces" },
  { name: "MOCKTAIL CUP", unit: "Pieces" },
  { name: "PIZZA BOX", unit: "Pieces" },
  { name: "PRINTED BURGER & S/W BOX", unit: "Pieces" },
  { name: "MINI LOUNGE POPCORN", unit: "Pieces" },
  { name: "PRINTED BOAT BOX", unit: "Pieces" },
  { name: "3 CP PLATE", unit: "Pieces" },
  { name: "NEW SMALL POPCORN BOX", unit: "Pieces" },
  { name: "NEW LARGE POPCORN BOX", unit: "Pieces" },
  { name: "NEW REGULAR POPCORN BOX", unit: "Pieces" },
  { name: "COFFEE 150", unit: "Pieces" },
  { name: "CHATPLATE", unit: "Pieces" },
  { name: "900ML CUP", unit: "Pieces" },
  { name: "450ML COKE CUP", unit: "Pieces" },
  { name: "650ML COKE CUP", unit: "Pieces" },
  { name: "300ML COKE CUP", unit: "Pieces" },
  { name: "ICE CUP", unit: "Pieces" },
  // HD
  { name: "SWIGGY CONTAINER 500 ML", unit: "Pieces" },
  { name: "SWIGGY 750 ML CONTAINER", unit: "Pieces" },
  { name: "SWIGGY 100 ML CONTAINER", unit: "Pieces" },
  { name: "SWIGGY 350 ML PET BOTTEL", unit: "Pieces" },
  { name: "MEDIUM COVER", unit: "Pieces" },
];

/**
 * Idempotent: adds any missing Vista product and assigns every one of them to every section,
 * after the section's existing products, in sheet order. Existing products, units and
 * assignments are left as they are.
 */
async function main() {
  const db = drizzle({ client: neon(requireEnv("DATABASE_URL")), schema });

  await db
    .insert(schema.products)
    .values(VISTA_PRODUCTS.map((p) => ({ productName: p.name, unit: p.unit })))
    .onConflictDoNothing();

  const names = VISTA_PRODUCTS.map((p) => p.name.toLowerCase());
  const rows = await db.select({ id: schema.products.id, name: schema.products.productName }).from(schema.products);
  const idOf = new Map(rows.map((r) => [r.name.toLowerCase(), r.id]));
  const missing = names.filter((n) => !idOf.has(n));
  if (missing.length) throw new Error(`Products not found after insert: ${missing.join(", ")}`);

  const sections = await db.select({ id: schema.sections.id, slug: schema.sections.slug }).from(schema.sections);
  for (const section of sections) {
    const assigned = await db
      .select({ productId: schema.sectionProducts.productId, order: schema.sectionProducts.displayOrder })
      .from(schema.sectionProducts)
      .where(eq(schema.sectionProducts.sectionId, section.id));
    const have = new Set(assigned.map((a) => a.productId));
    let order = assigned.reduce((max, a) => Math.max(max, a.order), 0);
    const values = VISTA_PRODUCTS.map((p) => idOf.get(p.name.toLowerCase())!)
      .filter((id) => !have.has(id))
      .map((productId) => ({ sectionId: section.id, productId, displayOrder: ++order }));
    if (values.length) await db.insert(schema.sectionProducts).values(values).onConflictDoNothing();
    console.log(`${section.slug}: ${values.length} added, ${VISTA_PRODUCTS.length - values.length} already there`);
  }
  console.log(`Vista products ready: ${VISTA_PRODUCTS.length}`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
