"use server";

import { randomUUID } from "node:crypto";
import { and, eq, isNull, sql } from "drizzle-orm";
import { refresh } from "next/cache";
import { atomic, db } from "@kg/db";
import { dataTables } from "@kg/core/test-mode";
import { sections } from "@kg/db/schema";
import { type ActionResult, runAction, UserError, type FieldErrors } from "@kg/core/action";
import { auditInto, auditStatement, auditTable } from "@kg/core/audit";
import { assertCounter } from "@/lib/auth/dal";
import { getCountableProducts } from "@/lib/data/products";
import { assertStockOpen } from "@/lib/data/shifts";
import { assertEveningOpen } from "@/lib/data/evening-gate";
import { getEntry } from "@/lib/data/stock";
import { getBusinessDate } from "@kg/core/dates";
import { maxClosing, parseOptionalQuantity, sameQuantity, toDbQuantity, toNumber } from "@kg/core/quantity";
import { type CountShift, isCountShift, SHIFT_LABEL } from "@/lib/count-shift";
import { pgArray } from "@/lib/sql-arrays";
import { uuidSchema } from "@/lib/validation";

/** Not every section stocks every product: a blank count is "not counted" (null). */
const NOTHING_COUNTED = "Enter the quantity of at least one product. Products this section does not have can be left blank.";
const dbQuantity = (v: number | null) => (v === null ? null : toDbQuantity(v));
const arrayQuantity = (v: number | null) => (v === null ? "NULL" : toDbQuantity(v));

/*
 * Each submission is validated against a fresh read, then written as ONE
 * atomic batch (single round trip, single transaction). Concurrency rules are
 * enforced by the database itself:
 *  - opening (optional): the unique (section_id, business_date) index rejects
 *    a second opening for the same day, rolling back the whole batch;
 *  - closing after an opening: a conditional status flip (OPENING_COMPLETED →
 *    COMPLETED) gates the item and audit writes in the same transaction, so a
 *    second device changes nothing;
 *  - closing without an opening: the entry is created already COMPLETED (opening
 *    left empty); the same unique index rejects a concurrent opening or closing.
 *  - edits: allowed until the admin closes the day. A conditional bump of
 *    `updated_at` (still open, same status, same version the staff saw) gates
 *    the item and audit writes, so a stale or concurrent edit changes nothing.
 * A check constraint also guarantees closing ≤ opening + adjustment (when an
 * opening was counted).
 */

export type CountInput = {
  /** Section being counted; the signer must be allocated to it today. */
  sectionId: string;
  /** The business date the form was rendered for; guards against day roll-over. */
  businessDate: string;
  /** Whose closing this is: the morning shift's or the evening shift's. */
  shift: CountShift;
  /** productId → raw quantity text */
  quantities: Record<string, string>;
};

const PRODUCTS_CHANGED = "The admin changed this section's product list. Reload the page: counts already entered are kept.";

/**
 * The form sends every product it shows (blanks included), so the products it
 * lists must be exactly the ones being counted. One added or removed by the
 * admin since the page loaded would otherwise be dropped or recorded as "not
 * counted" without anyone noticing.
 */
function assertSameProducts(productIds: readonly string[], quantities: Record<string, string>): void {
  const known = new Set(productIds);
  const sent = Object.keys(quantities);
  if (sent.length !== known.size || sent.some((id) => !known.has(id))) throw new UserError(PRODUCTS_CHANGED);
}

function commonChecks(input: { businessDate: string; shift: unknown; quantities: unknown }): void {
  if (!input || typeof input !== "object" || typeof input.quantities !== "object" || input.quantities === null) {
    throw new UserError("Invalid submission.");
  }
  if (!isCountShift(input.shift)) throw new UserError("Invalid shift. Please reload the page.");
  if (input.businessDate !== getBusinessDate()) {
    throw new UserError("The business date has changed since this page was opened. Please reload the page.");
  }
}

export async function submitOpening(input: CountInput): Promise<ActionResult> {
  return runAction(async () => {
    const { stockEntries, stockEntryItems, countDrafts } = await dataTables();
    const { session, section } = await assertCounter(input?.sectionId);
    commonChecks(input);
    await assertStockOpen(session.userId, input.businessDate, input.shift);
    // The evening closing opens once every section's morning closing is in.
    await assertEveningOpen(input.businessDate, input.shift);
    const staffName = session.fullName;
    const { id: sectionId, name: sectionName } = section;
    const businessDate = input.businessDate;
    const shift = input.shift;

    const [productsList, drafts] = await Promise.all([
      getCountableProducts(sectionId),
      db
        .select({ productId: countDrafts.productId, quantity: countDrafts.quantity, countedBy: countDrafts.countedBy })
        .from(countDrafts)
        .where(
          and(eq(countDrafts.sectionId, sectionId), eq(countDrafts.businessDate, businessDate), eq(countDrafts.shift, shift), eq(countDrafts.stage, "OPENING")),
        ),
    ]);
    const draftBy = new Map(drafts.map((d) => [d.productId, d]));
    // Who counted each product: the person whose shared count matches what is submitted.
    const countedBy = (productId: string, value: number | null) => {
      if (value === null) return null;
      const d = draftBy.get(productId);
      return d?.countedBy && sameQuantity(toNumber(d.quantity), value) ? d.countedBy : staffName;
    };
    if (productsList.length === 0) throw new UserError("No products are assigned to this section yet.");
    assertSameProducts(
      productsList.map((p) => p.productId),
      input.quantities,
    );

    const errors: FieldErrors = {};
    const values = productsList.map((p) => {
      const parsed = parseOptionalQuantity(input.quantities[p.productId]);
      if (!parsed.ok) errors[p.productId] = parsed.error;
      return { ...p, opening: parsed.ok ? parsed.value : null };
    });
    if (Object.keys(errors).length) throw new UserError("Please correct the highlighted quantities.", errors);
    if (values.every((v) => v.opening === null)) throw new UserError(NOTHING_COUNTED);

    const entryId = randomUUID();
    await atomic([
      db.insert(stockEntries).values({
        id: entryId,
        sectionId,
        businessDate,
        shift,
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
          openingQuantity: dbQuantity(v.opening),
          openingCountedBy: countedBy(v.productId, v.opening),
        })),
      ),
      db
        .delete(countDrafts)
        .where(
          and(eq(countDrafts.sectionId, sectionId), eq(countDrafts.businessDate, businessDate), eq(countDrafts.shift, shift), eq(countDrafts.stage, "OPENING")),
        ),
      auditInto(await auditTable(), {
        userId: session.userId,
        action: "OPENING_SUBMITTED",
        entityType: "stock_entry",
        entityId: entryId,
        newValue: {
          section: sectionName,
          businessDate,
          shift,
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
    const { stockEntries, stockEntryItems, countDrafts, auditLogs } = await dataTables();
    const { session, section } = await assertCounter(input?.sectionId);
    commonChecks(input);
    await assertStockOpen(session.userId, input.businessDate, input.shift);
    // The evening closing opens once every section's morning closing is in.
    await assertEveningOpen(input.businessDate, input.shift);
    const entry = await getEntry(section.id, input.businessDate, input.shift);
    if (entry?.status === "COMPLETED")
      throw new UserError(`The ${SHIFT_LABEL[input.shift].toLowerCase()} closing has already been submitted. Use “Edit counts” to change it.`);
    if (!entry) return closingOnly(input, session, section);
    // After an opening, the closing counts exactly the opening's products.
    assertSameProducts(
      entry.items.map((i) => i.productId),
      input.quantities,
    );
    const staffName = session.fullName;
    const businessDate = input.businessDate;
    const shift = input.shift;

    const errors: FieldErrors = {};
    const values = entry.items.map((item) => {
      const parsed = parseOptionalQuantity(input.quantities[item.productId]);
      const max = maxClosing(item.opening, item.adjustment);
      if (!parsed.ok) errors[item.productId] = parsed.error;
      else if (max !== null && parsed.value !== null && parsed.value > max) errors[item.productId] = `Cannot exceed available stock (${max})`;
      return { ...item, closing: parsed.ok ? parsed.value : null };
    });
    if (Object.keys(errors).length) throw new UserError("Please correct the highlighted quantities.", errors);
    if (values.every((v) => v.closing === null)) throw new UserError(NOTHING_COUNTED);

    // Unique marker of THIS submission; later statements only apply if our status flip won.
    const submittedAt = new Date();
    const won = sql`EXISTS (SELECT 1 FROM ${stockEntries} e WHERE e.id = ${entry.id} AND e.status = 'COMPLETED' AND e.closing_submitted_at = ${submittedAt.toISOString()}::timestamptz)`;
    const auditValue = JSON.stringify({
      section: section.name,
      businessDate,
      shift,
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
            closing_counted_by = CASE WHEN v.q IS NULL THEN NULL ELSE coalesce((
              SELECT d.counted_by FROM ${countDrafts} d
              WHERE d.section_id = ${section.id} AND d.business_date = ${businessDate} AND d.shift = ${shift} AND d.stage = 'CLOSING'
                AND d.product_id = i.product_id AND d.quantity = v.q
            ), ${staffName}) END
        FROM unnest(${pgArray(
          values.map((v) => v.id),
          "uuid",
        )}, ${pgArray(
          values.map((v) => arrayQuantity(v.closing)),
          "numeric",
        )}) AS v(id, q)
        WHERE i.id = v.id AND i.stock_entry_id = ${entry.id} AND ${won}
      `),
      db.execute(sql`
        DELETE FROM ${countDrafts}
        WHERE section_id = ${section.id} AND business_date = ${businessDate} AND shift = ${shift} AND stage = 'CLOSING' AND ${won}
      `),
      db.execute(sql`
        INSERT INTO ${auditLogs} (user_id, action, entity_type, entity_id, new_value)
        SELECT ${session.userId}::uuid, 'CLOSING_SUBMITTED', 'stock_entry', ${entry.id}, ${auditValue}::jsonb
        WHERE ${won}
      `),
    ])) as [{ id: string }[], unknown, unknown, unknown];

    if (flipped.length === 0) throw new UserError("This closing has already been submitted. Reload the page.");

    refresh();
    return { ok: true, message: "Closing stock submitted." };
  });
}

/**
 * Closing without an opening count (opening is optional): the day's entry is
 * created already completed, with the section's products and no opening.
 */
async function closingOnly(
  input: CountInput,
  session: Awaited<ReturnType<typeof assertCounter>>["session"],
  section: Awaited<ReturnType<typeof assertCounter>>["section"],
): Promise<ActionResult> {
  const { stockEntries, stockEntryItems, countDrafts } = await dataTables();
  const staffName = session.fullName;
  const { id: sectionId, name: sectionName } = section;
  const businessDate = input.businessDate;
  const shift = input.shift;

  const [productsList, drafts] = await Promise.all([
    getCountableProducts(sectionId),
    db
      .select({ productId: countDrafts.productId, quantity: countDrafts.quantity, countedBy: countDrafts.countedBy })
      .from(countDrafts)
      .where(
        and(eq(countDrafts.sectionId, sectionId), eq(countDrafts.businessDate, businessDate), eq(countDrafts.shift, shift), eq(countDrafts.stage, "CLOSING")),
      ),
  ]);
  if (productsList.length === 0) throw new UserError("No products are assigned to this section yet.");
  assertSameProducts(
    productsList.map((p) => p.productId),
    input.quantities,
  );
  const draftBy = new Map(drafts.map((d) => [d.productId, d]));
  const countedBy = (productId: string, value: number | null) => {
    if (value === null) return null;
    const d = draftBy.get(productId);
    return d?.countedBy && sameQuantity(toNumber(d.quantity), value) ? d.countedBy : staffName;
  };

  const errors: FieldErrors = {};
  const values = productsList.map((p) => {
    const parsed = parseOptionalQuantity(input.quantities[p.productId]);
    if (!parsed.ok) errors[p.productId] = parsed.error;
    return { ...p, closing: parsed.ok ? parsed.value : null };
  });
  if (Object.keys(errors).length) throw new UserError("Please correct the highlighted quantities.", errors);
  if (values.every((v) => v.closing === null)) throw new UserError(NOTHING_COUNTED);

  const entryId = randomUUID();
  const now = new Date();
  await atomic([
    db.insert(stockEntries).values({
      id: entryId,
      sectionId,
      businessDate,
      shift,
      status: "COMPLETED",
      closingStaffName: staffName,
      closingSubmittedAt: now,
    }),
    db.insert(stockEntryItems).values(
      values.map((v) => ({
        stockEntryId: entryId,
        productId: v.productId,
        productName: v.productName,
        unit: v.unit,
        displayOrder: v.displayOrder,
        openingQuantity: null,
        closingQuantity: dbQuantity(v.closing),
        closingCountedBy: countedBy(v.productId, v.closing),
      })),
    ),
    // The shift's opening can no longer be counted: drop both stages' shared drafts.
    db.delete(countDrafts).where(and(eq(countDrafts.sectionId, sectionId), eq(countDrafts.businessDate, businessDate), eq(countDrafts.shift, shift))),
    auditInto(await auditTable(), {
      userId: session.userId,
      action: "CLOSING_SUBMITTED",
      entityType: "stock_entry",
      entityId: entryId,
      newValue: {
        section: sectionName,
        businessDate,
        shift,
        staffName,
        withoutOpening: true,
        items: values.map((v) => ({ product: v.productName, closing: v.closing, countedBy: countedBy(v.productId, v.closing) })),
      },
    }),
  ]);

  refresh();
  return { ok: true, message: "Closing stock submitted." };
}

export type EditInput = {
  sectionId: string;
  businessDate: string;
  shift: CountShift;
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
    const { stockEntries, stockEntryItems, auditLogs } = await dataTables();
    const { session, section } = await assertCounter(input?.sectionId);
    if (!input || typeof input.opening !== "object" || input.opening === null || typeof input.version !== "string") {
      throw new UserError("Invalid submission.");
    }
    commonChecks({ businessDate: input.businessDate, shift: input.shift, quantities: input.opening });
    await assertStockOpen(session.userId, input.businessDate, input.shift);
    // The evening closing opens once every section's morning closing is in.
    await assertEveningOpen(input.businessDate, input.shift);
    const staffName = session.fullName;
    const businessDate = input.businessDate;
    const shift = input.shift;

    const entry = await getEntry(section.id, businessDate, shift);
    if (!entry) throw new UserError("There is nothing to edit yet. Reload the page.");
    if (entry.closedAt) throw new UserError(LOCKED);
    if (entry.updatedAt.toISOString() !== input.version) throw new UserError(STALE);
    const withClosing = entry.status === "COMPLETED";
    if (withClosing !== (typeof input.closing === "object" && input.closing !== null)) throw new UserError(STALE);
    // A day closed without an opening count has no opening to edit.
    const withOpening = entry.openingSubmittedAt !== null;
    if (!withOpening && Object.keys(input.opening).length) throw new UserError(STALE);

    const known = new Set(entry.items.map((i) => i.productId));
    const keys = [...Object.keys(input.opening), ...Object.keys(input.closing ?? {})];
    if (keys.some((id) => !known.has(id))) throw new UserError(STALE);

    const errors: FieldErrors = {};
    const values = entry.items.map((item) => {
      let opening = item.opening;
      if (withOpening) {
        const o = parseOptionalQuantity(input.opening[item.productId]);
        if (!o.ok) errors[`o-${item.productId}`] = o.error;
        else if (o.value !== null && item.adjustment < 0 && o.value + item.adjustment < 0) {
          // Receipts already moved stock out of this section; the opening can't go below that.
          errors[`o-${item.productId}`] = `Must be at least ${-item.adjustment} (already sent out)`;
        } else opening = o.value;
      }
      let closing = item.closing;
      if (withClosing) {
        const c = parseOptionalQuantity(input.closing![item.productId]);
        const max = maxClosing(opening, item.adjustment);
        if (!c.ok) errors[`c-${item.productId}`] = c.error;
        else if (max !== null && c.value !== null && c.value > max) errors[`c-${item.productId}`] = `Cannot exceed available stock (${max})`;
        else closing = c.value;
      }
      return { item, opening, closing };
    });
    if (Object.keys(errors).length) throw new UserError("Please correct the highlighted quantities.", errors);
    if (withOpening && !withClosing && values.every((v) => v.opening === null)) throw new UserError(NOTHING_COUNTED);
    if (withClosing && values.every((v) => v.closing === null)) throw new UserError(NOTHING_COUNTED);

    const changed = values.filter((v) => !sameQuantity(v.opening, v.item.opening) || !sameQuantity(v.closing, v.item.closing));
    if (changed.length === 0) throw new UserError("Nothing changed.");

    // Unique marker of THIS edit; later statements only apply if our version bump won.
    const editedAt = new Date();
    const won = sql`EXISTS (SELECT 1 FROM ${stockEntries} e WHERE e.id = ${entry.id} AND e.closed_at IS NULL AND e.updated_at = ${editedAt.toISOString()}::timestamptz)`;
    const ids = pgArray(
      changed.map((v) => v.item.id),
      "uuid",
    );
    const openings = pgArray(
      changed.map((v) => arrayQuantity(v.opening)),
      "numeric",
    );
    const snapshot = (v: (typeof changed)[number], useNew: boolean) => ({
      product: v.item.productName,
      opening: useNew ? v.opening : v.item.opening,
      ...(withClosing ? { closing: useNew ? v.closing : v.item.closing } : {}),
    });
    const oldValue = JSON.stringify({ items: changed.map((v) => snapshot(v, false)) });
    const newValue = JSON.stringify({
      section: section.name,
      businessDate,
      shift,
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
            SET opening_quantity = v.o, closing_quantity = v.c,
                opening_counted_by = CASE WHEN i.opening_quantity IS DISTINCT FROM v.o THEN ${staffName} ELSE i.opening_counted_by END,
                closing_counted_by = CASE WHEN i.closing_quantity IS DISTINCT FROM v.c THEN ${staffName} ELSE i.closing_counted_by END,
                updated_at = now()
            FROM unnest(${ids}, ${openings}, ${pgArray(
              changed.map((v) => arrayQuantity(v.closing)),
              "numeric",
            )}) AS v(id, o, c)
            WHERE i.id = v.id AND i.stock_entry_id = ${entry.id} AND ${won}
          `)
        : db.execute(sql`
            UPDATE ${stockEntryItems} AS i
            SET opening_quantity = v.o,
                opening_counted_by = CASE WHEN i.opening_quantity IS DISTINCT FROM v.o THEN ${staffName} ELSE i.opening_counted_by END,
                updated_at = now()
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
      const fresh = await getEntry(section.id, businessDate, shift);
      throw new UserError(fresh?.closedAt ? LOCKED : STALE);
    }

    refresh();
    return { ok: true, message: `${changed.length} product${changed.length === 1 ? "" : "s"} updated` };
  });
}

/**
 * Saves the order in which products appear in one-by-one counting for the
 * section (shared by everyone counting it). An empty list
 * resets to the admin's order.
 */
export async function saveCountOrder(sectionId: string, productIds: string[]): Promise<ActionResult> {
  return runAction(async () => {
    const { session, section } = await assertCounter(sectionId);
    if (!Array.isArray(productIds) || productIds.length > 2000 || productIds.some((id) => !uuidSchema.safeParse(id).success)) {
      throw new UserError("Invalid order.");
    }
    const order = [...new Set(productIds)];
    await atomic([
      db.update(sections).set({ countOrder: order }).where(eq(sections.id, section.id)),
      // The order is a setting of the (shared) section, not test data: always the real log.
      auditStatement({
        userId: session.userId,
        action: "COUNT_ORDER_CHANGED",
        entityType: "section",
        entityId: section.id,
        newValue: { section: section.name, products: order.length, reset: order.length === 0 },
      }),
    ]);
    refresh();
    return { ok: true, message: order.length ? "Counting order saved." : "Counting order reset." };
  });
}
