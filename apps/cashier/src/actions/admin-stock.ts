"use server";

import { eq, sql } from "drizzle-orm";
import { refresh } from "next/cache";
import { db, withTransaction } from "@kg/db";
import { dataTables } from "@kg/core/test-mode";
import { pgArray } from "@/lib/sql-arrays";
import { type DataTables, sections } from "@kg/db/schema";
import { type ActionResult, runAction, UserError, type FieldErrors } from "@kg/core/action";
import { dataAudit } from "@kg/core/audit";
import { assertPermission, assertStockLocker } from "@/lib/auth/dal";
import { lockedSheetsWith } from "@/lib/data/closing";
import { available, parseAdjustment, parseQuantity, sameQuantity, toDbQuantity, toNumber } from "@kg/core/quantity";
import { fieldErrorsOf, isoDateSchema, reasonSchema, staffNameSchema, uuidSchema } from "@/lib/validation";

export type CorrectionInput = {
  entryId: string;
  /** `updatedAt` (ISO) of the entry the admin edited; rejects stale edits. */
  version: string;
  openingStaffName: string;
  closingStaffName: string;
  reason: string;
  items: { itemId: string; opening: string; adjustment: string; closing: string }[];
};

type Snapshot = { product: string; opening: number | null; adjustment: number; closing: number | null };

/**
 * Admin correction of a submitted count. Can fix quantities and names, record
 * an authorised adjustment (stock received / wastage), and complete a missing
 * closing count. Allowed at any time, also once the count is closed or its sheet is
 * locked: those stop the counting staff, not the office. Every change is audited with before/after values and a reason.
 */
export async function correctStockEntry(input: CorrectionInput): Promise<ActionResult> {
  return runAction(async () => {
    const { stockEntries, stockEntryItems } = await dataTables();
    const session = await assertPermission("closing");
    if (!uuidSchema.safeParse(input?.entryId).success || !Array.isArray(input.items)) {
      throw new UserError("Invalid request.");
    }
    const reason = reasonSchema.safeParse(input.reason ?? "");
    if (!reason.success) throw new UserError("Please give a reason for this correction.", { reason: fieldErrorsOf(reason.error).form });

    const corrected = await withTransaction(async (tx) => {
      // Lock the entry alone: FOR UPDATE OF cannot name a schema-qualified table (test mode).
      const [entry] = await tx
        .select({
          id: stockEntries.id,
          status: stockEntries.status,
          updatedAt: stockEntries.updatedAt,
          businessDate: stockEntries.businessDate,
          shift: stockEntries.shift,
          openingStaffName: stockEntries.openingStaffName,
          closingStaffName: stockEntries.closingStaffName,
          openingSubmittedAt: stockEntries.openingSubmittedAt,
          sectionId: stockEntries.sectionId,
        })
        .from(stockEntries)
        .where(eq(stockEntries.id, input.entryId))
        .for("update");
      if (!entry) throw new UserError("This stock record no longer exists.");
      const [section] = await tx.select({ name: sections.name, slug: sections.slug }).from(sections).where(eq(sections.id, entry.sectionId));
      if (entry.updatedAt.toISOString() !== input.version) {
        throw new UserError("This record was changed by someone else since you opened it. Reload and try again.");
      }

      const items = await tx.select().from(stockEntryItems).where(eq(stockEntryItems.stockEntryId, entry.id));
      const submitted = new Map(input.items.map((i) => [i.itemId, i]));
      if (submitted.size !== items.length || items.some((i) => !submitted.has(i.id))) {
        throw new UserError("The product list does not match this record. Reload and try again.");
      }

      const errors: FieldErrors = {};
      const next = items.map((item) => {
        const raw = submitted.get(item.id)!;
        // Opening is optional: empty means it was not counted.
        const openingText = (raw.opening ?? "").trim();
        const opening = openingText === "" ? null : parseQuantity(openingText);
        const adjustment = parseAdjustment(raw.adjustment === "" ? "0" : raw.adjustment);
        const closingText = (raw.closing ?? "").trim();
        const closing = closingText === "" ? null : parseQuantity(closingText);
        if (opening && !opening.ok) errors[`${item.id}.opening`] = opening.error;
        if (!adjustment.ok) errors[`${item.id}.adjustment`] = adjustment.error;
        if (closing && !closing.ok) errors[`${item.id}.closing`] = closing.error;
        const o = opening && opening.ok ? opening.value : null;
        const a = adjustment.ok ? adjustment.value : 0;
        const c = closing && closing.ok ? closing.value : null;
        if (o !== null && adjustment.ok && available(o, a) < 0) errors[`${item.id}.adjustment`] = "Opening + adjustment cannot be negative";
        if (c !== null && o !== null && adjustment.ok && c > available(o, a)) {
          errors[`${item.id}.closing`] = `Cannot exceed available stock (${available(o, a)})`;
        }
        return { item, opening: o, adjustment: a, closing: c, openingBlank: opening === null };
      });

      // Not every section stocks every product: any product may be left blank (not counted).
      const opened = next.filter((n) => !n.openingBlank).length;
      const withOpening = opened > 0;
      const filled = next.filter((n) => n.closing !== null).length;
      const completing = entry.status === "OPENING_COMPLETED" && filled > 0;
      if (entry.status === "OPENING_COMPLETED" && !withOpening && !completing) {
        errors.form = "Enter at least one opening quantity, or closing quantities to complete the count.";
      } else if (entry.status === "COMPLETED" && filled === 0) {
        errors.form = "A completed count needs at least one closing quantity.";
      }

      // A name is needed for an opening count; without one it may be left empty.
      const openingName =
        withOpening || (input.openingStaffName ?? "").trim()
          ? staffNameSchema.safeParse(input.openingStaffName ?? "")
          : ({ success: true, data: null } as const);
      if (!openingName.success) errors.openingStaffName = fieldErrorsOf(openingName.error).form;
      let closingName: string | null = null;
      if (entry.status === "COMPLETED" || completing) {
        const parsed = staffNameSchema.safeParse(input.closingStaffName ?? "");
        if (!parsed.success) errors.closingStaffName = fieldErrorsOf(parsed.error).form;
        else closingName = parsed.data;
      }
      if (Object.keys(errors).length) throw new UserError(errors.form ?? "Please correct the highlighted fields.", errors);

      const snapshot = (n: { item: (typeof items)[number] }, o: number | null, a: number, c: number | null): Snapshot => ({
        product: n.item.productName,
        opening: o,
        adjustment: a,
        closing: c,
      });
      const changed = next.filter(
        (n) =>
          !sameQuantity(n.opening, toNumber(n.item.openingQuantity)) ||
          !sameQuantity(n.adjustment, toNumber(n.item.adjustmentQuantity)) ||
          !sameQuantity(n.closing, toNumber(n.item.closingQuantity)),
      );
      const openingStaff = withOpening ? openingName.data : null;
      const namesChanged = openingStaff !== entry.openingStaffName || (closingName !== null && closingName !== entry.closingStaffName);

      if (changed.length === 0 && !namesChanged) throw new UserError("Nothing changed.");

      if (changed.length > 0) {
        // One statement for every changed product (validated numbers only, see pgArray).
        const q = (v: number | null) => (v === null ? "NULL" : toDbQuantity(v));
        await tx.execute(sql`
          UPDATE ${stockEntryItems} AS i
          SET opening_quantity = v.o, adjustment_quantity = v.a, closing_quantity = v.c, updated_at = now()
          FROM unnest(
            ${pgArray(
              changed.map((n) => n.item.id),
              "uuid",
            )},
            ${pgArray(
              changed.map((n) => q(n.opening)),
              "numeric",
            )},
            ${pgArray(
              changed.map((n) => q(n.adjustment)),
              "numeric",
            )},
            ${pgArray(
              changed.map((n) => q(n.closing)),
              "numeric",
            )}
          ) AS v(id, o, a, c)
          WHERE i.id = v.id AND i.stock_entry_id = ${entry.id}
        `);
      }

      await tx
        .update(stockEntries)
        .set({
          openingStaffName: openingStaff,
          // Opening added to a day closed without one, or removed.
          openingSubmittedAt: withOpening ? (entry.openingSubmittedAt ?? new Date()) : null,
          ...(closingName !== null ? { closingStaffName: closingName } : {}),
          ...(completing ? { status: "COMPLETED" as const, closingSubmittedAt: new Date() } : {}),
        })
        .where(eq(stockEntries.id, entry.id));

      await dataAudit(
        {
          userId: session.userId,
          action: "STOCK_CORRECTED",
          entityType: "stock_entry",
          entityId: entry.id,
          oldValue: {
            openingStaffName: entry.openingStaffName,
            closingStaffName: entry.closingStaffName,
            status: entry.status,
            items: changed.map((n) =>
              snapshot(n, toNumber(n.item.openingQuantity), toNumber(n.item.adjustmentQuantity) ?? 0, toNumber(n.item.closingQuantity)),
            ),
          },
          newValue: {
            section: section?.name ?? "",
            businessDate: entry.businessDate,
            reason: reason.data,
            openingStaffName: openingStaff,
            closingStaffName: closingName ?? entry.closingStaffName,
            status: completing ? "COMPLETED" : entry.status,
            items: changed.map((n) => snapshot(n, n.opening, n.adjustment, n.closing)),
          },
        },
        tx,
      );
      return { date: entry.businessDate, slug: section?.slug ?? "", shift: entry.shift };
    });

    // A locked sheet keeps the figures it was locked with, whatever is corrected afterwards.
    const locked = await lockedSheetsWith(corrected.date, corrected.slug, corrected.shift);
    refresh();
    return {
      ok: true,
      message: locked.length
        ? `Correction saved and logged. The locked ${locked.join(" and ")} closing keeps its figures: unlock it and lock it again to take this in.`
        : "Correction saved and logged.",
    };
  });
}

/*
 * Closing locks a completed count for staff (they can edit until then);
 * reopening unlocks it again. Each is ONE statement: the conditional update
 * and its audit rows are written together, and only rows that actually
 * changed are audited, so double clicks and races are harmless.
 */

type Changed = { entity_id: string };

function closeStatement({ stockEntries, auditLogs }: DataTables, adminId: string, where: ReturnType<typeof sql>) {
  return sql`
    WITH changed AS (
      UPDATE ${stockEntries} SET closed_at = now(), closed_by = ${adminId}::uuid, updated_at = now()
      WHERE status = 'COMPLETED' AND closed_at IS NULL AND ${where}
      RETURNING id, section_id, business_date
    )
    INSERT INTO ${auditLogs} (user_id, action, entity_type, entity_id, new_value)
    SELECT ${adminId}::uuid, 'STOCK_CLOSED', 'stock_entry', c.id::text,
           jsonb_build_object('section', s.name, 'businessDate', c.business_date)
    FROM changed c JOIN ${sections} s ON s.id = c.section_id
    RETURNING entity_id
  `;
}

/** Close one section's completed count. */
export async function closeStockEntry(entryId: string): Promise<ActionResult> {
  return runAction(async () => {
    const session = await assertStockLocker();
    if (!uuidSchema.safeParse(entryId).success) throw new UserError("Invalid request.");
    const { rows } = await db.execute<Changed>(closeStatement(await dataTables(), session.userId, sql`id = ${entryId}::uuid`));
    if (rows.length === 0) throw new UserError("Only a count with its closing submitted can be closed, and it must not be closed already.");
    refresh();
    return { ok: true, message: "Stock closed. Staff can no longer edit it." };
  });
}

/** Close every section whose count is complete for a business date. */
export async function closeStockDay(businessDate: string): Promise<ActionResult> {
  return runAction(async () => {
    const session = await assertStockLocker();
    if (!isoDateSchema.safeParse(businessDate).success) throw new UserError("Invalid date.");
    const { rows } = await db.execute<Changed>(closeStatement(await dataTables(), session.userId, sql`business_date = ${businessDate}::date`));
    if (rows.length === 0) throw new UserError("No completed counts are waiting to be closed for this date.");
    refresh();
    return { ok: true, message: `Closed ${rows.length} count${rows.length === 1 ? "" : "s"}.` };
  });
}

/** Unlock a closed count so staff can edit it again. */
export async function reopenStockEntry(entryId: string): Promise<ActionResult> {
  return runAction(async () => {
    const { stockEntries, auditLogs } = await dataTables();
    const session = await assertStockLocker();
    if (!uuidSchema.safeParse(entryId).success) throw new UserError("Invalid request.");
    const [entry] = await db
      .select({ date: stockEntries.businessDate, shift: stockEntries.shift, slug: sections.slug })
      .from(stockEntries)
      .innerJoin(sections, eq(sections.id, stockEntries.sectionId))
      .where(eq(stockEntries.id, entryId));
    if (!entry) throw new UserError("This stock record no longer exists.");
    // Staff never change a count whose sheet is locked; the office can still correct it.
    const locked = await lockedSheetsWith(entry.date, entry.slug, entry.shift);
    if (locked.length > 0)
      throw new UserError(`The ${locked.join(" and ")} closing is locked. Unlock it to let staff edit this count, or correct the count yourself.`);
    const { rows } = await db.execute<Changed>(sql`
      WITH changed AS (
        UPDATE ${stockEntries} SET closed_at = NULL, closed_by = NULL, updated_at = now()
        WHERE id = ${entryId}::uuid AND closed_at IS NOT NULL
        RETURNING id, section_id, business_date
      )
      INSERT INTO ${auditLogs} (user_id, action, entity_type, entity_id, new_value)
      SELECT ${session.userId}::uuid, 'STOCK_REOPENED', 'stock_entry', c.id::text,
             jsonb_build_object('section', s.name, 'businessDate', c.business_date)
      FROM changed c JOIN ${sections} s ON s.id = c.section_id
      RETURNING entity_id
    `);
    if (rows.length === 0) throw new UserError("This count is not closed.");
    refresh();
    return { ok: true, message: "Stock reopened. Staff can edit it again." };
  });
}
