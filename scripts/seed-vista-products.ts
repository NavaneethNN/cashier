import { requireEnv } from "./env";
import { neon } from "@neondatabase/serverless";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/neon-http";
import * as schema from "../src/db/schema";

/**
 * The products of the Vista "Stock Closing Sheet", in sheet order (Sl. No 1–43).
 * Names are exactly as printed on the sheet, so a downloaded sheet can be matched row by row.
 * The sheet has no units, so none are set (unit stays empty).
 */
const VISTA_PRODUCTS: string[] = [
  // Bakery Items
  "VEG PUFF",
  "EGG PUFF",
  "SAMOSA",
  "LOUNGE VEGPUFF",
  "PANEER PUFF",
  "BROWINE",
  // MRP Items
  "COCONATA DRINK",
  "MONSTER ULTRA",
  "MONSTER",
  "ZERO COKE TIN",
  "TENDER COCUNUT",
  "THUMS UP TIN",
  "ZERO-1 PANNER ROSE",
  "ZERO-1 LEMON ROSE",
  "ZERO-1 JEERA ROSE",
  "SARAKKU MIX",
  "BANANA CHIP",
  "PEANUT KADLEAI",
  "VEDICA BISLERI",
  // Packing Items
  "MILKSHAKE CUP",
  "COFFEE CUP 250 ML",
  "PRINTED FRIES PLATE",
  "MOCKTAIL CUP",
  "PIZZA BOX",
  "PRINTED BURGER & S/W BOX",
  "MINI LOUNGE POPCORN",
  "PRINTED BOAT BOX",
  "3 CP PLATE",
  "NEW SMALL POPCORN BOX",
  "NEW LARGE POPCORN BOX",
  "NEW REGULAR POPCORN BOX",
  "COFFEE 150",
  "CHATPLATE",
  "900ML CUP",
  "450ML COKE CUP",
  "650ML COKE CUP",
  "300ML COKE CUP",
  "ICE CUP",
  // HD
  "SWIGGY CONTAINER 500 ML",
  "SWIGGY 750 ML CONTAINER",
  "SWIGGY 100 ML CONTAINER",
  "SWIGGY 350 ML PET BOTTEL",
  "MEDIUM COVER",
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
    .values(VISTA_PRODUCTS.map((name) => ({ productName: name, unit: "" })))
    .onConflictDoNothing();

  const names = VISTA_PRODUCTS.map((name) => name.toLowerCase());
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
    const values = VISTA_PRODUCTS.map((name) => idOf.get(name.toLowerCase())!)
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
