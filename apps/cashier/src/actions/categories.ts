"use server";

import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";
import { type Tx, withTransaction } from "@kg/db";
import { productCategories, products } from "@kg/db/schema";
import { type ActionResult, runAction, UserError } from "@kg/core/action";
import { audit } from "@kg/core/audit";
import { assertPermission } from "@/lib/auth/dal";
import { categoryNameSchema, fieldErrorsOf, uuidSchema } from "@/lib/validation";

/*
 * Product categories (Admin → Products → Categories, and the store person's Categories page):
 * the Stock Closing Sheet's groups. The admin, duty officers and the store person may add,
 * rename, reorder and delete categories (an empty one only) and put products in them. Every
 * write takes one lock, so two people editing at once never mix their orders, and is audited.
 */

function parse<T extends z.ZodType>(schema: T, input: unknown): z.output<T> {
  const result = schema.safeParse(input);
  if (!result.success) throw new UserError("Please correct the highlighted fields.", fieldErrorsOf(result.error));
  return result.data;
}

const CHANGED = "The categories changed meanwhile (on another device). Reload the page and try again.";

/** Category writes wait for each other until the transaction ends. */
const serialize = (tx: Tx) => tx.execute(sql`select pg_advisory_xact_lock(hashtext('product_categories'))`);

async function categoryOf(tx: Tx, id: string) {
  const [row] = await tx.select({ id: productCategories.id, name: productCategories.name }).from(productCategories).where(eq(productCategories.id, id));
  if (!row) throw new UserError("This category no longer exists. Reload the page.");
  return row;
}

async function nameTaken(tx: Tx, name: string, except?: string) {
  const rows = await tx
    .select({ id: productCategories.id })
    .from(productCategories)
    .where(sql`lower(${productCategories.name}) = lower(${name})`);
  return rows.some((r) => r.id !== except);
}

const nameInput = z.object({ name: categoryNameSchema });

/** Adds a category at the end of the list. */
export async function createCategory(input: z.input<typeof nameInput>): Promise<ActionResult> {
  return runAction(async () => {
    const session = await assertPermission("closing");
    const { name } = parse(nameInput, input);
    await withTransaction(async (tx) => {
      await serialize(tx);
      if (await nameTaken(tx, name)) throw new UserError("A category with this name already exists.", { name: "Name already in use" });
      const [row] = await tx
        .insert(productCategories)
        .values({ name, displayOrder: sql`(select coalesce(max(${productCategories.displayOrder}), 0) + 1 from ${productCategories})` })
        .returning({ id: productCategories.id });
      await audit({ userId: session.userId, action: "CATEGORY_CREATED", entityType: "product_category", entityId: row.id, newValue: { name } }, tx);
    });
    refresh();
    return { ok: true, message: `Category “${name}” added` };
  });
}

const renameInput = z.object({ id: uuidSchema, name: categoryNameSchema });

export async function renameCategory(input: z.input<typeof renameInput>): Promise<ActionResult> {
  return runAction(async () => {
    const session = await assertPermission("closing");
    const { id, name } = parse(renameInput, input);
    const changed = await withTransaction(async (tx) => {
      await serialize(tx);
      const current = await categoryOf(tx, id);
      if (current.name === name) return false;
      if (await nameTaken(tx, name, id)) throw new UserError("A category with this name already exists.", { name: "Name already in use" });
      await tx.update(productCategories).set({ name }).where(eq(productCategories.id, id));
      await audit(
        {
          userId: session.userId,
          action: "CATEGORY_RENAMED",
          entityType: "product_category",
          entityId: id,
          oldValue: { name: current.name },
          newValue: { name },
        },
        tx,
      );
      return true;
    });
    refresh();
    return { ok: true, message: changed ? `Renamed to “${name}”` : "Nothing changed" };
  });
}

const deleteInput = z.object({ id: uuidSchema });

/** Deletes a category that holds no product (active or not). */
export async function deleteCategory(input: z.input<typeof deleteInput>): Promise<ActionResult> {
  return runAction(async () => {
    const session = await assertPermission("closing");
    const { id } = parse(deleteInput, input);
    const name = await withTransaction(async (tx) => {
      await serialize(tx);
      const current = await categoryOf(tx, id);
      const [{ n }] = await tx
        .select({ n: sql<number>`count(*)::int` })
        .from(products)
        .where(eq(products.categoryId, id));
      if (n > 0)
        throw new UserError(`“${current.name}” still has ${n} product${n === 1 ? "" : "s"}. Move ${n === 1 ? "it" : "them"} to another category first.`);
      await tx.delete(productCategories).where(eq(productCategories.id, id));
      await audit({ userId: session.userId, action: "CATEGORY_DELETED", entityType: "product_category", entityId: id, oldValue: { name: current.name } }, tx);
      return current.name;
    });
    refresh();
    return { ok: true, message: `Category “${name}” deleted` };
  });
}

const orderInput = z.object({ ids: z.array(uuidSchema).min(1).max(200) });

/** Sets the categories' order: `ids` is every category, in the new order. */
export async function saveCategoryOrder(input: z.input<typeof orderInput>): Promise<ActionResult> {
  return runAction(async () => {
    const session = await assertPermission("closing");
    const { ids } = parse(orderInput, input);
    await withTransaction(async (tx) => {
      await serialize(tx);
      const all = await tx
        .select({ id: productCategories.id, name: productCategories.name })
        .from(productCategories)
        .orderBy(asc(productCategories.displayOrder), asc(productCategories.name));
      if (new Set(ids).size !== ids.length || ids.length !== all.length || all.some((c) => !ids.includes(c.id))) throw new UserError(CHANGED);
      for (const [i, id] of ids.entries())
        await tx
          .update(productCategories)
          .set({ displayOrder: i + 1 })
          .where(eq(productCategories.id, id));
      const nameOf = new Map(all.map((c) => [c.id, c.name]));
      await audit(
        {
          userId: session.userId,
          action: "CATEGORIES_REORDERED",
          entityType: "product_category",
          entityId: null,
          oldValue: { order: all.map((c) => c.name) },
          newValue: { order: ids.map((id) => nameOf.get(id)!) },
        },
        tx,
      );
    });
    refresh();
    return { ok: true, message: "Category order saved" };
  });
}

const productsOrderInput = z.object({ categoryId: uuidSchema, productIds: z.array(uuidSchema).min(1).max(1000) });

/** Sets the order of a category's products: `productIds` is every product in it, in the new order. */
export async function saveCategoryProducts(input: z.input<typeof productsOrderInput>): Promise<ActionResult> {
  return runAction(async () => {
    const session = await assertPermission("closing");
    const { categoryId, productIds } = parse(productsOrderInput, input);
    const name = await withTransaction(async (tx) => {
      await serialize(tx);
      const category = await categoryOf(tx, categoryId);
      const inside = await tx
        .select({ id: products.id, name: products.productName })
        .from(products)
        .where(eq(products.categoryId, categoryId))
        .orderBy(asc(products.categoryOrder), asc(products.productName));
      if (new Set(productIds).size !== productIds.length || productIds.length !== inside.length || inside.some((p) => !productIds.includes(p.id)))
        throw new UserError(CHANGED);
      for (const [i, id] of productIds.entries())
        await tx
          .update(products)
          .set({ categoryOrder: i + 1 })
          .where(eq(products.id, id));
      const nameOf = new Map(inside.map((p) => [p.id, p.name]));
      await audit(
        {
          userId: session.userId,
          action: "CATEGORY_PRODUCTS_REORDERED",
          entityType: "product_category",
          entityId: categoryId,
          oldValue: { order: inside.map((p) => p.name) },
          newValue: { category: category.name, order: productIds.map((id) => nameOf.get(id)!) },
        },
        tx,
      );
      return category.name;
    });
    refresh();
    return { ok: true, message: `${name}: order saved` };
  });
}

const setInput = z.object({ productIds: z.array(uuidSchema).min(1).max(1000), categoryId: uuidSchema.nullable() });

/**
 * Puts products in a category (at its end, in the order given) or takes them out of their
 * category (`categoryId` null: no category, so off the Stock Closing Sheet). Products already in
 * that category stay where they are.
 */
export async function setProductCategory(input: z.input<typeof setInput>): Promise<ActionResult> {
  return runAction(async () => {
    const session = await assertPermission("closing");
    const { productIds, categoryId } = parse(setInput, input);
    const ids = [...new Set(productIds)];
    const result = await withTransaction(async (tx) => {
      await serialize(tx);
      const target = categoryId ? await categoryOf(tx, categoryId) : null;
      const rows = await tx
        .select({ id: products.id, name: products.productName, categoryId: products.categoryId, category: productCategories.name })
        .from(products)
        .leftJoin(productCategories, eq(productCategories.id, products.categoryId))
        .where(inArray(products.id, ids));
      if (rows.length !== ids.length) throw new UserError("A product no longer exists. Reload the page.");
      const moving = ids.map((id) => rows.find((r) => r.id === id)!).filter((r) => r.categoryId !== categoryId);
      if (moving.length === 0) return { moved: 0, target };
      if (target) {
        const [{ last }] = await tx
          .select({ last: sql<number>`coalesce(max(${products.categoryOrder}), 0)::int` })
          .from(products)
          .where(eq(products.categoryId, target.id));
        for (const [i, p] of moving.entries())
          await tx
            .update(products)
            .set({ categoryId: target.id, categoryOrder: last + i + 1 })
            .where(eq(products.id, p.id));
      } else {
        await tx
          .update(products)
          .set({ categoryId: null, categoryOrder: null })
          .where(
            and(
              inArray(
                products.id,
                moving.map((p) => p.id),
              ),
              sql`${products.categoryId} is not null`,
            ),
          );
      }
      await audit(
        moving.map((p) => ({
          userId: session.userId,
          action: "PRODUCT_CATEGORY_SET" as const,
          entityType: "product" as const,
          entityId: p.id,
          oldValue: { category: p.category },
          newValue: { product: p.name, category: target?.name ?? null },
        })),
        tx,
      );
      return { moved: moving.length, target };
    });
    refresh();
    if (result.moved === 0) return { ok: true, message: "Nothing changed" };
    const what = result.moved === 1 ? "Product" : `${result.moved} products`;
    return { ok: true, message: result.target ? `${what} moved to “${result.target.name}”` : `${what} taken off the Stock Closing Sheet (no category)` };
  });
}
