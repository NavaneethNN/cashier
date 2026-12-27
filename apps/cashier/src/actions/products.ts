"use server";

import { randomUUID } from "node:crypto";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";
import type { BatchItem } from "drizzle-orm/batch";
import { atomic, db, withTransaction } from "@kg/db";
import { productCategories, products, sectionProducts } from "@kg/db/schema";
import { type ActionResult, runAction, UserError } from "@kg/core/action";
import { audit, auditStatement, type AuditEvent } from "@kg/core/audit";
import { assertPermission } from "@/lib/auth/dal";
import { getStockSections } from "@/lib/data/sections";
import { pairKey, planAssignments } from "@/lib/section-assignments";
import { pgArray } from "@/lib/sql-arrays";
import { unassignStatement } from "@/lib/unassign-product";
import { can } from "@/lib/permissions";
import { fieldErrorsOf, productNameSchema, unitSchema, uuidSchema } from "@/lib/validation";

/*
 * Every write here is one transaction with its audit entry, an atomic batch (one HTTP round
 * trip) wherever nothing has to be read in between. Uniqueness and foreign keys are enforced by the database and
 * translated to friendly messages by runAction.
 */

const productFields = z.object({ productName: productNameSchema, unit: unitSchema });

function parse<T extends z.ZodType>(schema: T, input: unknown): z.output<T> {
  const result = schema.safeParse(input);
  if (!result.success) throw new UserError("Please correct the highlighted fields.", fieldErrorsOf(result.error));
  return result.data;
}

async function sectionNames(ids: string[]): Promise<Map<string, string>> {
  const all = new Map((await getStockSections()).map((s) => [s.id, s.name]));
  if (ids.some((id) => !all.has(id))) throw new UserError("Unknown section selected.");
  return all;
}

/** Next free position at the end of a section's active list (evaluated inside the batch). */
const nextOrder = (sectionId: string) =>
  sql<number>`(select coalesce(max(${sectionProducts.displayOrder}), 0) + 1 from ${sectionProducts} where ${sectionProducts.sectionId} = ${sectionId} and ${sectionProducts.isActive})`;

/** Statements that add (or re-activate) a product in a section, at `position` (1-based) or the end. */
function placeInSection(sectionId: string, productId: string, position?: number | null) {
  const order = position ? sql<number>`${position}` : nextOrder(sectionId);
  const insert = db
    .insert(sectionProducts)
    .values({ sectionId, productId, displayOrder: order, isActive: true })
    .onConflictDoUpdate({
      target: [sectionProducts.sectionId, sectionProducts.productId],
      set: { isActive: true, displayOrder: sql`excluded.display_order`, updatedAt: new Date() },
    });
  if (!position) return [insert];
  const shift = db
    .update(sectionProducts)
    .set({ displayOrder: sql`${sectionProducts.displayOrder} + 1` })
    .where(
      and(
        eq(sectionProducts.sectionId, sectionId),
        eq(sectionProducts.isActive, true),
        sql`${sectionProducts.displayOrder} >= ${position}`,
      ),
    );
  return [shift, insert];
}

const createSchema = productFields.extend({
  sectionIds: z.array(uuidSchema).max(20),
  /** Its category (at its end), or none: not on the Stock Closing Sheet. */
  categoryId: uuidSchema.nullable().optional(),
  position: z.number().int().min(1).max(10_000).nullable().optional(),
  isActive: z.boolean(),
});

export async function createProduct(input: z.input<typeof createSchema>): Promise<ActionResult> {
  return runAction(async () => {
    const session = await assertPermission("products");
    const data = parse(createSchema, input);
    // Categories decide what is on the Stock Closing Sheet, so they follow that permission.
    if (data.categoryId && !can(session.access, "closing", "EDIT")) throw new UserError("Your role cannot set a product category. Leave it at No category.");
    const sectionIds = [...new Set(data.sectionIds)];
    const names = await sectionNames(sectionIds);
    const id = randomUUID();
    const category = data.categoryId
      ? (await db.select({ id: productCategories.id, name: productCategories.name }).from(productCategories).where(eq(productCategories.id, data.categoryId)))[0]
      : null;
    if (data.categoryId && !category) throw new UserError("That category no longer exists. Reload the page.");

    await atomic([
      db.insert(products).values({
        id,
        productName: data.productName,
        unit: data.unit,
        isActive: data.isActive,
        ...(category
          ? {
              categoryId: category.id,
              categoryOrder: sql<number>`(select coalesce(max(${products.categoryOrder}), 0) + 1 from ${products} where ${products.categoryId} = ${category.id})`,
            }
          : {}),
      }),
      ...sectionIds.flatMap((sid) => placeInSection(sid, id, data.position)),
      auditStatement([
        {
          userId: session.userId,
          action: "PRODUCT_CREATED",
          entityType: "product",
          entityId: id,
          newValue: { productName: data.productName, unit: data.unit, isActive: data.isActive, ...(category ? { category: category.name } : {}) },
        },
        ...sectionIds.map(
          (sid): AuditEvent => ({
            userId: session.userId,
            action: "PRODUCT_ASSIGNED",
            entityType: "section_products",
            entityId: id,
            newValue: { product: data.productName, section: names.get(sid), position: data.position ?? "end" },
          }),
        ),
      ]),
    ]);

    refresh();
    return { ok: true, message: `“${data.productName}” added.` };
  });
}

const updateSchema = productFields.extend({ id: uuidSchema });

export async function updateProduct(input: z.input<typeof updateSchema>): Promise<ActionResult> {
  return runAction(async () => {
    const session = await assertPermission("products");
    const data = parse(updateSchema, input);
    const [current] = await db
      .select({ productName: products.productName, unit: products.unit })
      .from(products)
      .where(eq(products.id, data.id));
    if (!current) throw new UserError("Product not found.");
    if (current.productName === data.productName && current.unit === data.unit) throw new UserError("Nothing changed.");

    await atomic([
      db.update(products).set({ productName: data.productName, unit: data.unit }).where(eq(products.id, data.id)),
      auditStatement({
        userId: session.userId,
        action: "PRODUCT_UPDATED",
        entityType: "product",
        entityId: data.id,
        oldValue: current,
        newValue: { productName: data.productName, unit: data.unit },
      }),
    ]);

    refresh();
    return { ok: true, message: "Product updated" };
  });
}

const activeSchema = z.object({ id: uuidSchema, isActive: z.boolean() });

export async function setProductActive(input: z.input<typeof activeSchema>): Promise<ActionResult> {
  return runAction(async () => {
    const session = await assertPermission("products");
    const data = parse(activeSchema, input);
    const row = await withTransaction(async (tx) => {
      const [row] = await tx.update(products).set({ isActive: data.isActive }).where(eq(products.id, data.id)).returning({ productName: products.productName });
      if (!row) throw new UserError("Product not found.");
      await audit(
        {
          userId: session.userId,
          action: data.isActive ? "PRODUCT_ACTIVATED" : "PRODUCT_DEACTIVATED",
          entityType: "product",
          entityId: data.id,
          oldValue: { isActive: !data.isActive },
          newValue: { product: row.productName, isActive: data.isActive },
        },
        tx,
      );
      return row;
    });
    refresh();
    return { ok: true, message: `“${row.productName}” ${data.isActive ? "activated" : "deactivated"}.` };
  });
}

const assignSchema = z.object({ sectionId: uuidSchema, productIds: z.array(uuidSchema).min(1).max(500) });

export async function assignProducts(input: z.input<typeof assignSchema>): Promise<ActionResult> {
  return runAction(async () => {
    const session = await assertPermission("products");
    const data = parse(assignSchema, input);
    const ids = [...new Set(data.productIds)];
    const names = await sectionNames([data.sectionId]);

    const rows = await db
      .select({ id: products.id, productName: products.productName, assigned: sectionProducts.isActive })
      .from(products)
      .leftJoin(sectionProducts, and(eq(sectionProducts.productId, products.id), eq(sectionProducts.sectionId, data.sectionId)))
      .where(inArray(products.id, ids))
      .orderBy(asc(products.productName));
    if (rows.length !== ids.length) throw new UserError("One or more products no longer exist.");
    const toAdd = rows.filter((r) => !r.assigned);
    if (toAdd.length === 0) throw new UserError("Those products are already in this section.");

    // Each insert's "next position" subquery sees the previous inserts (same transaction).
    await atomic([
      ...toAdd.flatMap((r) => placeInSection(data.sectionId, r.id)),
      auditStatement(
        toAdd.map((r) => ({
          userId: session.userId,
          action: "PRODUCT_ASSIGNED" as const,
          entityType: "section_products" as const,
          entityId: r.id,
          newValue: { product: r.productName, section: names.get(data.sectionId), position: "end" },
        })),
      ),
    ]);

    refresh();
    return { ok: true, message: `${toAdd.length} product(s) added to the section.` };
  });
}

const assignmentsSchema = z.object({
  changes: z
    .array(z.object({ sectionId: uuidSchema, productId: uuidSchema, shown: z.boolean() }))
    .min(1)
    .max(10_000),
});

/**
 * Shows or hides many products in many sections at once (the admin grid).
 * Changes already in the requested state are skipped, so a stale or repeated
 * save is harmless. Newly shown products go to the end of the section's order.
 * A shift whose opening is submitted keeps the opening's products for its closing.
 */
export async function saveSectionAssignments(input: z.input<typeof assignmentsSchema>): Promise<ActionResult> {
  return runAction(async () => {
    const session = await assertPermission("products");
    const { changes } = parse(assignmentsSchema, input);
    const sectionIds = [...new Set(changes.map((c) => c.sectionId))];
    const productIds = [...new Set(changes.map((c) => c.productId))];
    const sectionName = await sectionNames(sectionIds);

    const [found, current] = await Promise.all([
      db.select({ id: products.id, productName: products.productName }).from(products).where(inArray(products.id, productIds)),
      db
        .select({ sectionId: sectionProducts.sectionId, productId: sectionProducts.productId })
        .from(sectionProducts)
        .where(
          and(
            eq(sectionProducts.isActive, true),
            inArray(sectionProducts.sectionId, sectionIds),
            inArray(sectionProducts.productId, productIds),
          ),
        ),
    ]);
    if (found.length !== productIds.length) throw new UserError("One or more products no longer exist. Reload and try again.");

    const plans = planAssignments(new Set(current.map((r) => pairKey(r.sectionId, r.productId))), changes);
    if (plans.length === 0) return { ok: true, message: "Already saved." };

    const productName = new Map(found.map((p) => [p.id, p.productName]));
    const names = (ids: string[]) => ids.map((id) => productName.get(id));
    const statements: BatchItem<"pg">[] = [];
    const audit: AuditEvent[] = [];
    const base = { userId: session.userId, entityType: "section_products" } as const;
    for (const { sectionId, show, hide } of plans) {
      const section = sectionName.get(sectionId);
      // Each insert's "next position" subquery sees the previous inserts (same transaction).
      statements.push(...show.flatMap((productId) => placeInSection(sectionId, productId)));
      if (show.length) {
        audit.push({ ...base, entityId: sectionId, action: "PRODUCT_ASSIGNED", newValue: { section, products: names(show), position: "end" } });
      }
      if (hide.length) {
        statements.push(
          db
            .update(sectionProducts)
            .set({ isActive: false })
            .where(and(eq(sectionProducts.sectionId, sectionId), eq(sectionProducts.isActive, true), inArray(sectionProducts.productId, hide))),
        );
        audit.push({ ...base, entityId: sectionId, action: "PRODUCT_UNASSIGNED", oldValue: { section, products: names(hide) } });
      }
    }
    await atomic([...statements, auditStatement(audit)]);

    refresh();
    const summary = plans
      .map(({ sectionId, show, hide }) =>
        [sectionName.get(sectionId), [show.length && `${show.length} shown`, hide.length && `${hide.length} hidden`].filter(Boolean).join(", ")].join(": "),
      )
      .join(" · ");
    return { ok: true, message: `Saved. ${summary}.` };
  });
}

const unassignSchema = z.object({ sectionId: uuidSchema, productId: uuidSchema });

/** Removes a product from a section's list. History is untouched (counts snapshot their items). */
export async function unassignProduct(input: z.input<typeof unassignSchema>): Promise<ActionResult> {
  return runAction(async () => {
    const session = await assertPermission("products");
    const data = parse(unassignSchema, input);
    const row = await withTransaction(async (tx) => {
      const [row] = await unassignStatement(tx, data.sectionId, data.productId);
      if (row) await audit({ userId: session.userId, action: "PRODUCT_UNASSIGNED", entityType: "section_products", entityId: data.productId, oldValue: row }, tx);
      return row;
    });
    if (!row) throw new UserError("This product is not assigned to the section.");
    refresh();
    return { ok: true, message: `Removed from ${row.section}. Past counts are kept.` };
  });
}

const orderSchema = z.object({ sectionId: uuidSchema, productIds: z.array(uuidSchema).max(1000) });

/** Persists a section's full display order (1..n) in one statement. */
export async function saveSectionOrder(input: z.input<typeof orderSchema>): Promise<ActionResult> {
  return runAction(async () => {
    const session = await assertPermission("products");
    const data = parse(orderSchema, input);
    const names = await sectionNames([data.sectionId]);

    const current = await db
      .select({ productId: sectionProducts.productId, productName: products.productName })
      .from(sectionProducts)
      .innerJoin(products, eq(products.id, sectionProducts.productId))
      .where(and(eq(sectionProducts.sectionId, data.sectionId), eq(sectionProducts.isActive, true)))
      .orderBy(asc(sectionProducts.displayOrder), asc(products.productName));

    const currentIds = current.map((c) => c.productId);
    const sameSet =
      currentIds.length === data.productIds.length &&
      new Set(data.productIds).size === data.productIds.length &&
      data.productIds.every((id) => currentIds.includes(id));
    if (!sameSet) throw new UserError("The product list changed while you were editing. Reload and try again.");
    if (currentIds.every((id, i) => id === data.productIds[i])) throw new UserError("The order is unchanged.");

    const name = new Map(current.map((c) => [c.productId, c.productName]));
    await atomic([
      db.execute(sql`
        UPDATE ${sectionProducts} AS sp
        SET display_order = v.ord, updated_at = now()
        FROM unnest(${pgArray(data.productIds, "uuid")}, ${pgArray(data.productIds.map((_, i) => String(i + 1)), "int")}) AS v(pid, ord)
        WHERE sp.section_id = ${data.sectionId} AND sp.product_id = v.pid AND sp.is_active
      `),
      auditStatement({
        userId: session.userId,
        action: "PRODUCTS_REORDERED",
        entityType: "section_products",
        entityId: data.sectionId,
        oldValue: { section: names.get(data.sectionId), order: current.map((c) => c.productName) },
        newValue: { section: names.get(data.sectionId), order: data.productIds.map((id) => name.get(id)) },
      }),
    ]);

    refresh();
    return { ok: true, message: "Display order saved. Staff will see it immediately." };
  });
}
