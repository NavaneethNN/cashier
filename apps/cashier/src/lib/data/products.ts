import "server-only";
import { and, asc, eq, sql } from "drizzle-orm";
import { db } from "@kg/db";
import { products, sectionProducts } from "@kg/db/schema";
import { DEFAULT_UNITS } from "@/lib/constants";

export type CatalogItem = {
  productId: string;
  productName: string;
  unit: string;
  productActive: boolean;
  displayOrder: number;
};

/**
 * Products currently assigned to a section, in admin-defined order.
 * Includes globally deactivated products (flagged) so admin can see them.
 */
async function getSectionCatalog(sectionId: string): Promise<CatalogItem[]> {
  return db
    .select({
      productId: products.id,
      productName: products.productName,
      unit: products.unit,
      productActive: products.isActive,
      displayOrder: sectionProducts.displayOrder,
    })
    .from(sectionProducts)
    .innerJoin(products, eq(products.id, sectionProducts.productId))
    .where(and(eq(sectionProducts.sectionId, sectionId), eq(sectionProducts.isActive, true)))
    .orderBy(asc(sectionProducts.displayOrder), asc(products.productName));
}

/** What staff count: active assignments of active products, in order. */
export async function getCountableProducts(sectionId: string): Promise<CatalogItem[]> {
  return (await getSectionCatalog(sectionId)).filter((p) => p.productActive);
}

export type ProductWithSections = {
  id: string;
  productName: string;
  unit: string;
  isActive: boolean;
  createdAt: Date;
  sectionIds: string[];
};

/** Full product catalogue with the sections each product is actively assigned to. */
export async function getAllProducts(): Promise<ProductWithSections[]> {
  const rows = await db
    .select({
      id: products.id,
      productName: products.productName,
      unit: products.unit,
      isActive: products.isActive,
      createdAt: products.createdAt,
      sectionIds: sql<string[]>`coalesce(array_agg(${sectionProducts.sectionId}) filter (where ${sectionProducts.isActive}), '{}')`,
    })
    .from(products)
    .leftJoin(sectionProducts, eq(sectionProducts.productId, products.id))
    .groupBy(products.id)
    .orderBy(asc(products.productName));
  return rows;
}

/** Default units plus any custom unit already in use. */
export async function getUnits(): Promise<string[]> {
  const rows = await db.selectDistinct({ unit: products.unit }).from(products);
  const seen = new Set<string>(DEFAULT_UNITS);
  const custom = rows
    .map((r) => r.unit)
    .filter((u) => u && !seen.has(u))
    .sort();
  return [...DEFAULT_UNITS, ...custom];
}

/** sectionId → number of products staff will count (active assignment + active product). */
export async function getCountableCounts(): Promise<Map<string, number>> {
  const rows = await db
    .select({ sectionId: sectionProducts.sectionId, n: sql<number>`count(*)::int` })
    .from(sectionProducts)
    .innerJoin(products, eq(products.id, sectionProducts.productId))
    .where(and(eq(sectionProducts.isActive, true), eq(products.isActive, true)))
    .groupBy(sectionProducts.sectionId);
  return new Map(rows.map((r) => [r.sectionId, r.n]));
}

export type Assignment = CatalogItem & { sectionId: string };

/** Every active assignment across all sections, in display order (one query for the products page). */
export async function getAllAssignments(): Promise<Assignment[]> {
  return db
    .select({
      sectionId: sectionProducts.sectionId,
      productId: products.id,
      productName: products.productName,
      unit: products.unit,
      productActive: products.isActive,
      displayOrder: sectionProducts.displayOrder,
    })
    .from(sectionProducts)
    .innerJoin(products, eq(products.id, sectionProducts.productId))
    .where(eq(sectionProducts.isActive, true))
    .orderBy(asc(sectionProducts.sectionId), asc(sectionProducts.displayOrder), asc(products.productName));
}
