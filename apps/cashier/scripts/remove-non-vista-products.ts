import { requireEnv } from "@kg/config/env";
import { neon } from "@neondatabase/serverless";
import { and, eq, inArray, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/neon-http";
import * as schema from "@kg/db/schema";
import { VISTA_PRODUCTS, vistaKey } from "../src/lib/vista-products";

/**
 * Keeps only the Vista sheet's products. Every other product is taken out of all
 * sections; it is deleted if it was never counted, or made inactive if past counts
 * use it (those counts keep their history).
 * Dry run by default; pass --yes to apply.
 */
async function main() {
  const apply = process.argv.includes("--yes");
  const db = drizzle({ client: neon(requireEnv("DATABASE_URL")), schema });
  const onSheet = new Set(VISTA_PRODUCTS.map(vistaKey));

  const all = await db
    .select({
      id: schema.products.id,
      name: schema.products.productName,
      isActive: schema.products.isActive,
    })
    .from(schema.products);
  const assigned = new Set(
    (
      await db
        .selectDistinct({ id: schema.sectionProducts.productId })
        .from(schema.sectionProducts)
    ).map((r) => r.id),
  );
  const missing = VISTA_PRODUCTS.filter(
    (n) => !all.some((p) => vistaKey(p.name) === vistaKey(n)),
  );
  if (missing.length) {
    throw new Error(
      `Vista products missing (run npm run db:seed:vista first): ${missing.join(", ")}`,
    );
  }
  // Non-sheet products still active or in a section (already handled ones are skipped).
  const old = all.filter(
    (p) => !onSheet.has(vistaKey(p.name)) && (p.isActive || assigned.has(p.id)),
  );
  if (old.length === 0) {
    console.log("Only Vista products are present. Nothing to do.");
    return;
  }
  const ids = old.map((p) => p.id);
  const used = new Set(
    (
      await db
        .selectDistinct({ id: schema.stockEntryItems.productId })
        .from(schema.stockEntryItems)
        .where(inArray(schema.stockEntryItems.productId, ids))
    ).map((r) => r.id),
  );
  const remove = old.filter((p) => !used.has(p.id));
  const deactivate = old.filter((p) => used.has(p.id));
  console.log(
    `Delete (never counted): ${remove.map((p) => p.name).join(", ") || "none"}`,
  );
  console.log(
    `Make inactive (used in past counts, history kept): ${deactivate.map((p) => p.name).join(", ") || "none"}`,
  );
  if (!apply) {
    console.log("Dry run. Pass --yes to apply.");
    return;
  }

  await db.batch([
    db
      .delete(schema.sectionProducts)
      .where(inArray(schema.sectionProducts.productId, ids)),
    db
      .delete(schema.countDrafts)
      .where(inArray(schema.countDrafts.productId, ids)),
    db.update(schema.sections).set({
      countOrder: sql`coalesce((SELECT array_agg(x ORDER BY i) FROM unnest(${schema.sections.countOrder}) WITH ORDINALITY AS t(x, i)
          WHERE NOT (x = ANY(${`{${ids.join(",")}}`}::uuid[]))), '{}'::uuid[])`,
    }),
    ...(deactivate.length
      ? [
          db
            .update(schema.products)
            .set({ isActive: false })
            .where(
              and(
                inArray(
                  schema.products.id,
                  deactivate.map((p) => p.id),
                ),
                eq(schema.products.isActive, true),
              ),
            ),
        ]
      : []),
    ...(remove.length
      ? [
          db.delete(schema.products).where(
            inArray(
              schema.products.id,
              remove.map((p) => p.id),
            ),
          ),
        ]
      : []),
  ]);
  console.log("Done. Only the Vista products remain in the sections.");
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
