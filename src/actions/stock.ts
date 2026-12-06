"use server";

import { randomUUID } from "node:crypto";
import { and, eq, isNull, sql } from "drizzle-orm";
import { refresh } from "next/cache";
import { atomic, db } from "@/db";
import { auditLogs, countDrafts, sections, stockEntries, stockEntryItems } from "@/db/schema";
import { type ActionResult, runAction, UserError, type FieldErrors } from "@/lib/action";
import { auditStatement } from "@/lib/audit";
import { assertStaff } from "@/lib/auth/dal";
import { getCountableProducts } from "@/lib/data/products";
import { getEntry } from "@/lib/data/stock";
import { getBusinessDate } from "@/lib/dates";
import { available, parseQuantity, sameQuantity, toDbQuantity, toNumber } from "@/lib/quantity";
import { pgArray } from "@/lib/sql-arrays";
import { fieldErrorsOf, staffNameSchema, uuidSchema } from "@/lib/validation";

/*
 * Each submission is validated against a fresh read, then written as ONE
 * atomic batch (single round trip, single transaction). Concurrency rules are
 * enforced by the database itself:
 *  - opening: the unique (section_id, business_date) index rejects a second
 *    opening for the same day, rolling back the whole batch;
 *  - closing: a conditional status flip (OPENING_COMPLETED → COMPLETED) gates
 *    the item and audit writes in the same transaction, so a second device
 *    changes nothing.
 *  - edits: allowed until the admin closes the day. A conditional bump of
 *    `updated_at` (still open, same status, same version the staff saw) gates
 *    the item and audit writes, so a stale or concurrent edit changes nothing.
 * A check constraint also guarantees closing ≤ opening + adjustment.
 */

export type CountInput = {
  /** The business date the form was rendered for; guards against day roll-over. */
  businessDate: string;
  staffName: string;
  /** productId → raw quantity text */
  quantities: Record<string, string>;
};

function commonChecks(input: CountInput): string {
  if (!input || typeof input !== "object" || typeof input.quantities !== "object" || input.quantities === null) {
    throw new UserError("Invalid submission.");
  }
  if (input.businessDate !== getBusinessDate()) {
    throw new UserError("The business date has changed since this page was opened. Please reload the page.");
  }
  const name = staffNameSchema.safeParse(input.staffName ?? "");
  if (!name.success) throw new UserError("Please enter your name.", { staffName: fieldErrorsOf(name.error).form });
  return name.data;
}

export async function submitOpening(input: CountInput): Promise<ActionResult> {
  return runAction(async () => {
    const session = await assertStaff();
    const staffName = commonChecks(input);
    const { id: sectionId, name: sectionName } = session.section;
    const businessDate = input.businessDate;

    const [productsList, drafts] = await Promise.all([
      getCountableProducts(sectionId),
      db
        .select({ productId: countDrafts.productId, quantity: countDrafts.quantity, countedBy: countDrafts.countedBy })
        .from(countDrafts)
        .where(and(eq(countDrafts.sectionId, sectionId), eq(countDrafts.businessDate, businessDate), eq(countDrafts.stage, "OPENING"))),
    ]);
    const draftBy = new Map(drafts.map((d) => [d.productId, d]));
    // Who counted each product: the person whose shared count matches what is submitted.
    const countedBy = (productId: string, value: number) => {
      const d = draftBy.get(productId);
      return d?.countedBy && sameQuantity(toNumber(d.quantity), value) ? d.countedBy : staffName;
    };
    if (productsList.length === 0) throw new UserError("No products are assigned to this section yet.");
    const known = new Set(productsList.map((p) => p.productId));
    if (Object.keys(input.quantities).some((id) => !known.has(id))) {
      throw new UserError("The product list was changed by Admin. Please reload the page and recount.");
    }

    const errors: FieldErrors = {};
    const values = productsList.map((p) => {
      const parsed = parseQuantity(input.quantities[p.productId]);
      if (!parsed.ok) errors[p.productId] = parsed.error;
      return { ...p, opening: parsed.ok ? parsed.value : 0 };
    });
    if (Object.keys(errors).length) throw new UserError("Please enter a valid quantity for every product.", errors);

    const entryId = randomUUID();
    await atomic([
      db.insert(stockEntries).values({
        id: entryId,
        sectionId,
        businessDate,
        status: "OPENING_COMPLETED",
        openingStaffName: staffName,
        openingSubmittedAt: new Date(),
      }),
      db.insert(stockEntryItems).values(
        values.map((v) => ({
          stockEntryId: entryId,
          productId: v.productId,
          productName: v.productName,
          unit: v.unit,
          displayOrder: v.displayOrder,
          openingQuantity: toDbQuantity(v.opening),
          openingCountedBy: countedBy(v.productId, v.opening),
        })),
      ),
      db
        .delete(countDrafts)
        .where(and(eq(countDrafts.sectionId, sectionId), eq(countDrafts.businessDate, businessDate), eq(countDrafts.stage, "OPENING"))),
      auditStatement({
        userId: session.userId,
        action: "OPENING_SUBMITTED",
        entityType: "stock_entry",
        entityId: entryId,
        newValue: {
          section: sectionName,
          businessDate,
          staffName,
          items: values.map((v) => ({ product: v.productName, opening: v.opening, countedBy: countedBy(v.productId, v.opening) })),
        },
      }),
    ]);

    refresh();
    return { ok: true, message: "Opening stock submitted." };
  });
}

export async function submitClosing(input: CountInput): Promise<ActionResult> {
  return runAction(async () => {
    const session = await assertStaff();
    const staffName = commonChecks(input);
    const businessDate = input.businessDate;

    const entry = await getEntry(session.section.id, businessDate);
    if (!entry) throw new UserError("Submit the opening stock before the closing stock.");
    if (entry.status === "COMPLETED") throw new UserError("Closing stock has already been submitted for today. Use “Edit counts” to change it.");

    const errors: FieldErrors = {};
    const values = entry.items.map((item) => {
      const parsed = parseQuantity(input.quantities[item.productId]);
      const max = available(item.opening, item.adjustment);
      if (!parsed.ok) errors[item.productId] = parsed.error;
      else if (parsed.value > max) errors[item.productId] = `Cannot exceed available stock (${max})`;
      return { ...item, closing: parsed.ok ? parsed.value : 0 };
    });
    if (Object.keys(errors).length) throw new UserError("Please correct the highlighted quantities.", errors);

    // Unique marker of THIS submission; later statements only apply if our status flip won.
    const submittedAt = new Date();
    const won = sql`EXISTS (SELECT 1 FROM ${stockEntries} e WHERE e.id = ${entry.id} AND e.status = 'COMPLETED' AND e.closing_submitted_at = ${submittedAt.toISOString()}::timestamptz)`;
    const auditValue = JSON.stringify({
      section: session.section.name,
      businessDate,
      staffName,
      items: values.map((v) => ({ product: v.productName, closing: v.closing })),
    });

    const [flipped] = (await atomic([
      db
        .update(stockEntries)
        .set({ status: "COMPLETED", closingStaffName: staffName, closingSubmittedAt: submittedAt })
        .where(and(eq(stockEntries.id, entry.id), eq(stockEntries.status, "OPENING_COMPLETED")))
        .returning({ id: stockEntries.id }),
      db.execute(sql`
        UPDATE ${stockEntryItems} AS i
        SET closing_quantity = v.q, updated_at = now(),
            closing_counted_by = coalesce((
              SELECT d.counted_by FROM ${countDrafts} d
              WHERE d.section_id = ${session.section.id} AND d.business_date = ${businessDate} AND d.stage = 'CLOSING'
                AND d.product_id = i.product_id AND d.quantity = v.q
            ), ${staffName})
        FROM unnest(${pgArray(values.map((v) => v.id), "uuid")}, ${pgArray(values.map((v) => toDbQuantity(v.closing)), "numeric")}) AS v(id, q)
        WHERE i.id = v.id AND i.stock_entry_id = ${entry.id} AND ${won}
      `),
      db.execute(sql`
        DELETE FROM ${countDrafts}
        WHERE section_id = ${session.section.id} AND business_date = ${businessDate} AND stage = 'CLOSING' AND ${won}
      `),
      db.execute(sql`
        INSERT INTO ${auditLogs} (user_id, action, entity_type, entity_id, new_value)
        SELECT ${session.userId}::uuid, 'CLOSING_SUBMITTED', 'stock_entry', ${entry.id}, ${auditValue}::jsonb
        WHERE ${won}
      `),
    ])) as [{ id: string }[], unknown, unknown, unknown];

    if (flipped.length === 0) throw new UserError("Closing stock has already been submitted for today. Reload the page.");

    refresh();
    return { ok: true, message: "Closing stock submitted." };
  });
}

export type EditInput = {
  businessDate: string;
  /** Who is making this edit (recorded in the audit log). */
  staffName: string;
  /** `updatedAt` (ISO) of the entry as the form was rendered; rejects stale edits. */
  version: string;
  /** productId → raw quantity text */
  opening: Record<string, string>;
  /** Required once the closing count has been submitted. */
  closing?: Record<string, string>;
};

const STALE = "These counts were changed on another device since you opened them. Reload the page and try again.";
const LOCKED = "The administrator has closed today's stock. Counts can no longer be edited.";

/**
 * Staff edit of today's submitted counts (opening, and closing once
 * submitted). Allowed until the admin closes the day.
 */
export async function editCounts(input: EditInput): Promise<ActionResult> {
  return runAction(async () => {
    const session = await assertStaff();
    if (!input || typeof input.opening !== "object" || input.opening === null || typeof input.version !== "string") {
      throw new UserError("Invalid submission.");
    }
    const staffName = commonChecks({ businessDate: input.businessDate, staffName: input.staffName, quantities: input.opening });
    const businessDate = input.businessDate;

    const entry = await getEntry(session.section.id, businessDate);
    if (!entry) throw new UserError("There is nothing to edit yet. Reload the page.");
    if (entry.closedAt) throw new UserError(LOCKED);
    if (entry.updatedAt.toISOString() !== input.version) throw new UserError(STALE);
    const withClosing = entry.status === "COMPLETED";
    if (withClosing !== (typeof input.closing === "object" && input.closing !== null)) throw new UserError(STALE);

    const known = new Set(entry.items.map((i) => i.productId));
    const keys = [...Object.keys(input.opening), ...Object.keys(input.closing ?? {})];
    if (keys.some((id) => !known.has(id))) throw new UserError(STALE);

    const errors: FieldErrors = {};
    const values = entry.items.map((item) => {
      const o = parseQuantity(input.opening[item.productId]);
      if (!o.ok) errors[`o-${item.productId}`] = o.error;
      const opening = o.ok ? o.value : item.opening;
      let closing = item.closing;
      if (withClosing) {
        const c = parseQuantity(input.closing![item.productId]);
        const max = available(opening, item.adjustment);
        if (!c.ok) errors[`c-${item.productId}`] = c.error;
        else if (c.value > max) errors[`c-${item.productId}`] = `Cannot exceed available stock (${max})`;
        else closing = c.value;
      }
      return { item, opening, closing };
    });
    if (Object.keys(errors).length) throw new UserError("Please correct the highlighted quantities.", errors);

    const changed = values.filter((v) => !sameQuantity(v.opening, v.item.opening) || !sameQuantity(v.closing, v.item.closing));
    if (changed.length === 0) throw new UserError("Nothing changed.");

    // Unique marker of THIS edit; later statements only apply if our version bump won.
    const editedAt = new Date();
    const won = sql`EXISTS (SELECT 1 FROM ${stockEntries} e WHERE e.id = ${entry.id} AND e.closed_at IS NULL AND e.updated_at = ${editedAt.toISOString()}::timestamptz)`;
    const ids = pgArray(changed.map((v) => v.item.id), "uuid");
    const openings = pgArray(changed.map((v) => toDbQuantity(v.opening)), "numeric");
    const snapshot = (v: (typeof changed)[number], useNew: boolean) => ({
      product: v.item.productName,
      opening: useNew ? v.opening : v.item.opening,
      ...(withClosing ? { closing: useNew ? v.closing : v.item.closing } : {}),
    });
    const oldValue = JSON.stringify({ items: changed.map((v) => snapshot(v, false)) });
    const newValue = JSON.stringify({
      section: session.section.name,
      businessDate,
      staffName,
      items: changed.map((v) => snapshot(v, true)),
    });

    const [bumped] = (await atomic([
      db
        .update(stockEntries)
        .set({ updatedAt: editedAt })
        .where(
          and(
            eq(stockEntries.id, entry.id),
            eq(stockEntries.status, entry.status),
            isNull(stockEntries.closedAt),
            sql`date_trunc('milliseconds', ${stockEntries.updatedAt}) = ${input.version}::timestamptz`,
          ),
        )
        .returning({ id: stockEntries.id }),
      withClosing
        ? db.execute(sql`
            UPDATE ${stockEntryItems} AS i
            SET opening_quantity = v.o, closing_quantity = v.c, updated_at = now()
            FROM unnest(${ids}, ${openings}, ${pgArray(changed.map((v) => toDbQuantity(v.closing!)), "numeric")}) AS v(id, o, c)
            WHERE i.id = v.id AND i.stock_entry_id = ${entry.id} AND ${won}
          `)
        : db.execute(sql`
            UPDATE ${stockEntryItems} AS i
            SET opening_quantity = v.o, updated_at = now()
            FROM unnest(${ids}, ${openings}) AS v(id, o)
            WHERE i.id = v.id AND i.stock_entry_id = ${entry.id} AND ${won}
          `),
      db.execute(sql`
        INSERT INTO ${auditLogs} (user_id, action, entity_type, entity_id, old_value, new_value)
        SELECT ${session.userId}::uuid, 'STOCK_EDITED', 'stock_entry', ${entry.id}, ${oldValue}::jsonb, ${newValue}::jsonb
        WHERE ${won}
      `),
    ])) as [{ id: string }[], unknown, unknown];

    if (bumped.length === 0) {
      const fresh = await getEntry(session.section.id, businessDate);
      throw new UserError(fresh?.closedAt ? LOCKED : STALE);
    }

    refresh();
    return { ok: true, message: `Saved changes to ${changed.length} product${changed.length === 1 ? "" : "s"}.` };
  });
}

/**
 * Saves the order in which products appear in one-by-one counting for the
 * signed-in section (shared by every device on that account). An empty list
 * resets to the admin's order.
 */
export async function saveCountOrder(productIds: string[]): Promise<ActionResult> {
  return runAction(async () => {
    const session = await assertStaff();
    if (!Array.isArray(productIds) || productIds.length > 2000 || productIds.some((id) => !uuidSchema.safeParse(id).success)) {
      throw new UserError("Invalid order.");
    }
    const order = [...new Set(productIds)];
    await atomic([
      db.update(sections).set({ countOrder: order }).where(eq(sections.id, session.section.id)),
      auditStatement({
        userId: session.userId,
        action: "COUNT_ORDER_CHANGED",
        entityType: "section",
        entityId: session.section.id,
        newValue: { section: session.section.name, products: order.length, reset: order.length === 0 },
      }),
    ]);
    refresh();
    return { ok: true, message: order.length ? "Counting order saved." : "Counting order reset." };
  });
}
