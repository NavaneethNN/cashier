import { requireEnv } from "./env";
import { neon } from "@neondatabase/serverless";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/neon-http";
import * as schema from "../src/db/schema";
import { KITCHEN_ONLY_PRODUCTS, VISTA_PRODUCTS } from "../src/lib/vista-products";
import { countsStock } from "../src/lib/constants";

/**
 * Idempotent: adds any missing Vista product and assigns them to the sections, after each
 * section's existing products, in sheet order: the Kitchen-only products to the Kitchen alone,
 * every other product to every section. Existing products, units and assignments are left as
 * they are.
 */
async function main() {
  const db = drizzle({ client: neon(requireEnv("DATABASE_URL")), schema });

  await db
    .insert(schema.products)
    .values(VISTA_PRODUCTS.map((name) => ({ productName: name, unit: "" })))
    .onConflictDoNothing();

  const names = VISTA_PRODUCTS.map((name) => name.toLowerCase());
  const rows = await db
    .select({ id: schema.products.id, name: schema.products.productName })
    .from(schema.products);
  const idOf = new Map(rows.map((r) => [r.name.toLowerCase(), r.id]));
  const missing = names.filter((n) => !idOf.has(n));
  if (missing.length)
    throw new Error(`Products not found after insert: ${missing.join(", ")}`);

  const sections = await db
    .select({ id: schema.sections.id, slug: schema.sections.slug })
    .from(schema.sections);
  // Cash-only sections (the Box Office) count no stock, so they get no products.
  for (const section of sections.filter((s) => countsStock(s.slug))) {
    const assigned = await db
      .select({
        productId: schema.sectionProducts.productId,
        order: schema.sectionProducts.displayOrder,
      })
      .from(schema.sectionProducts)
      .where(eq(schema.sectionProducts.sectionId, section.id));
    const have = new Set(assigned.map((a) => a.productId));
    let order = assigned.reduce((max, a) => Math.max(max, a.order), 0);
    const forSection = VISTA_PRODUCTS.filter(
      (name) => section.slug === "kitchen" || !KITCHEN_ONLY_PRODUCTS.includes(name),
    );
    const values = forSection.map((name) => idOf.get(name.toLowerCase())!)
      .filter((id) => !have.has(id))
      .map((productId) => ({
        sectionId: section.id,
        productId,
        displayOrder: ++order,
      }));
    if (values.length)
      await db
        .insert(schema.sectionProducts)
        .values(values)
        .onConflictDoNothing();
    console.log(
      `${section.slug}: ${values.length} added, ${forSection.length - values.length} already there`,
    );
  }
  console.log(`Vista products ready: ${VISTA_PRODUCTS.length}`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
