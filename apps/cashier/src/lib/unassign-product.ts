import { and, eq, sql } from "drizzle-orm";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import { sectionProducts } from "@kg/db/schema";

/**
 * The UPDATE that removes a product from a section's list (sets it inactive)
 * and returns its old position with the product and section names for the
 * audit row and the message.
 *
 * The names come from scalar subqueries in RETURNING. An earlier version
 * joined `products` and `sections` in UPDATE ... FROM with an ON clause that
 * referred to `section_products`, the table being updated; Postgres rejects
 * that (42P01 "invalid reference to FROM-clause entry"), so every removal
 * failed.
 */
export function unassignStatement<TQueryResult extends PgQueryResultHKT, TSchema extends Record<string, unknown>>(
  db: PgDatabase<TQueryResult, TSchema>,
  sectionId: string,
  productId: string,
) {
  return db
    .update(sectionProducts)
    .set({ isActive: false })
    .where(
      and(
        eq(sectionProducts.sectionId, sectionId),
        eq(sectionProducts.productId, productId),
        eq(sectionProducts.isActive, true),
      ),
    )
    .returning({
      displayOrder: sectionProducts.displayOrder,
      // Written out in full: drizzle drops table names from columns in a
      // single-table RETURNING, which would leave these "id" = "product_id".
      product: sql<string>`(select p.product_name from products p where p.id = section_products.product_id)`,
      section: sql<string>`(select s.name from sections s where s.id = section_products.section_id)`,
    });
}
