import "server-only";
import { cache } from "react";
import { asc, eq } from "drizzle-orm";
import { db } from "@kg/db";
import { productCategories, products, sectionProducts, sections } from "@kg/db/schema";
import { buildCatalog, type Catalog } from "@/lib/catalog";

export type CategoryInfo = { id: string; name: string; displayOrder: number };

/** The product categories, in order. */
export async function getCategories(): Promise<CategoryInfo[]> {
  return db
    .select({ id: productCategories.id, name: productCategories.name, displayOrder: productCategories.displayOrder })
    .from(productCategories)
    .orderBy(asc(productCategories.displayOrder), asc(productCategories.name));
}

/** The Stock Closing products and what each sheet lists (see src/lib/catalog.ts). Read once per request. */
export const getCatalog = cache(async (): Promise<Catalog> => {
  const [categories, productRows, ticks] = await Promise.all([
    getCategories(),
    db
      .select({ name: products.productName, isActive: products.isActive, categoryId: products.categoryId, categoryOrder: products.categoryOrder })
      .from(products),
    db
      .select({ name: products.productName, slug: sections.slug })
      .from(sectionProducts)
      .innerJoin(products, eq(products.id, sectionProducts.productId))
      .innerJoin(sections, eq(sections.id, sectionProducts.sectionId))
      .where(eq(sectionProducts.isActive, true)),
  ]);
  return buildCatalog({ categories, products: productRows, ticks });
});

export type BoardProduct = { id: string; name: string; unit: string; isActive: boolean; sections: string[] };
export type CategoryBoard = {
  categories: (CategoryInfo & { products: BoardProduct[] })[];
  /** Products without a category (not on the Stock Closing Sheet), active first. */
  uncategorised: BoardProduct[];
};

/** The Categories page: every category with its products in order, and the products without one. */
export async function getCategoryBoard(): Promise<CategoryBoard> {
  const [categories, rows, ticks] = await Promise.all([
    getCategories(),
    db
      .select({
        id: products.id,
        name: products.productName,
        unit: products.unit,
        isActive: products.isActive,
        categoryId: products.categoryId,
        categoryOrder: products.categoryOrder,
      })
      .from(products)
      .orderBy(asc(products.categoryOrder), asc(products.productName)),
    db
      .select({ productId: sectionProducts.productId, section: sections.name })
      .from(sectionProducts)
      .innerJoin(sections, eq(sections.id, sectionProducts.sectionId))
      .where(eq(sectionProducts.isActive, true))
      .orderBy(asc(sections.name)),
  ]);
  const sectionsOf = (id: string) => ticks.filter((t) => t.productId === id).map((t) => t.section);
  const product = (r: (typeof rows)[number]): BoardProduct => ({ id: r.id, name: r.name, unit: r.unit, isActive: r.isActive, sections: sectionsOf(r.id) });
  return {
    categories: categories.map((c) => ({ ...c, products: rows.filter((r) => r.categoryId === c.id).map(product) })),
    uncategorised: rows
      .filter((r) => r.categoryId === null)
      .sort((a, b) => Number(b.isActive) - Number(a.isActive) || a.name.localeCompare(b.name))
      .map(product),
  };
}
