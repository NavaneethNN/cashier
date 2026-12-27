"use server";

import { and, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import { refresh } from "next/cache";
import { db, withTransaction } from "@kg/db";
import { sections } from "@kg/db/schema";
import { type ActionResult, runAction, UserError } from "@kg/core/action";
import { dataAudit } from "@kg/core/audit";
import { assertPermission, assertStockLocker } from "@/lib/auth/dal";
import {
  type AdjustField,
  type Adjustments,
  adjustmentKey,
  changedByAdmin,
  type ClosingSnapshot,
  isAdjustField,
  readFigure,
} from "@/lib/closing-sheet";
import { closingStamp, getClosingPeriod, LOCATION_SLUGS, serializeClosingPeriod, SHEET_TITLE } from "@/lib/data/closing";
import { dataTables } from "@kg/core/test-mode";
import type { UploadSheet } from "@/lib/data/vista";
import { isUploadSheet } from "@/lib/vista-sheet";
import { isoDateSchema } from "@/lib/validation";
import { isVistaPeriod, periodInfo, type VistaPeriod } from "@/lib/vista-period";
import { getCatalog } from "@/lib/data/catalog";

export type ClosingTarget = { date: string; period: VistaPeriod; sheet: UploadSheet };

function target(input: unknown): ClosingTarget {
  const t = (input ?? {}) as Partial<ClosingTarget>;
  if (!isoDateSchema.safeParse(t.date).success || !isVistaPeriod(t.period) || !isUploadSheet(t.sheet))
    throw new UserError("Invalid request. Reload the page and try again.");
  return { date: t.date!, period: t.period, sheet: t.sheet! };
}

const lockedError = (t: ClosingTarget) =>
  new UserError(`${SHEET_TITLE[t.sheet]} ${periodInfo(t.period).title.toLowerCase()} closing is locked. Unlock it to make changes.`);

/** How the audit log names what a column held before the admin's change. */
const ORIGINAL_FIGURE: Record<AdjustField, string> = {
  opening: "Vista figure",
  transfers: "Vista figure",
  adjustments: "Vista figure",
  receipt: "staff entry",
  complimentary: "blank",
  wastage: "Vista figure",
  rejection: "staff entry",
  sales: "Vista figure",
  vistaClosing: "Vista figure",
  physical: "staff count",
  returnToStore: "blank",
  note: "no note",
};

/**
 * Sets one product's figure in one column of a closing sheet (any column but Total and
 * Variance, which are worked out). `value`: as typed (sums such as 10+2 allowed), "" to
 * leave it blank, or null to go back to the staff's or Vista's figure. The staff's own
 * counts and entries and the uploaded Vista report are not changed. Refused once the
 * sheet is locked.
 */
export async function adjustClosing(
  input: ClosingTarget & { product: string; field: AdjustField; value: string | null },
): Promise<ActionResult> {
  return runAction(async () => {
    const session = await assertPermission("closing");
    const t = target(input);
    const product = (await getCatalog()).products.find((p) => p === input?.product);
    if (!product) throw new UserError("This product is not on the Stock Closing Sheet.");
    if (!isAdjustField(input.field)) throw new UserError("Invalid request. Reload the page and try again.");
    const field = input.field;
    const reset = input.value === null;
    let value: number | string | null = null;
    if (!reset) {
      const parsed = readFigure(field, typeof input.value === "string" ? input.value : "");
      if (!parsed.ok) throw new UserError(parsed.error, { value: parsed.error });
      value = parsed.value;
    }
    const key = adjustmentKey(field, product);
    const { closingSheets } = await dataTables();

    const [before] = await db
      .select({ adjustments: closingSheets.adjustments, lockedAt: closingSheets.lockedAt })
      .from(closingSheets)
      .where(and(eq(closingSheets.businessDate, t.date), eq(closingSheets.period, t.period), eq(closingSheets.sheet, t.sheet)));
    if (before?.lockedAt) throw lockedError(t);
    const old = (before?.adjustments ?? {}) as Adjustments;
    const hadAdjustment = Object.hasOwn(old, key);
    if (reset && !hadAdjustment) return { ok: true };
    if (!reset && hadAdjustment && old[key] === value) return { ok: true };

    const patch = JSON.stringify(reset ? {} : { [key]: value });
    await withTransaction(async (tx) => {
      const rows = await tx
        .insert(closingSheets)
        .values({ businessDate: t.date, period: t.period, sheet: t.sheet, adjustments: reset ? {} : { [key]: value } })
        .onConflictDoUpdate({
          target: [closingSheets.businessDate, closingSheets.period, closingSheets.sheet],
          set: {
            adjustments: reset ? sql`${closingSheets.adjustments} - ${key}::text` : sql`${closingSheets.adjustments} || ${patch}::jsonb`,
            updatedAt: new Date(),
          },
          setWhere: isNull(closingSheets.lockedAt),
        })
        .returning({ id: closingSheets.id });
      if (rows.length === 0) throw lockedError(t);

      await dataAudit(
        {
        userId: session.userId,
        action: "CLOSING_ADJUSTED",
        entityType: "closing_sheet",
        entityId: rows[0].id,
        oldValue: { [field]: hadAdjustment ? old[key] : ORIGINAL_FIGURE[field] },
        newValue: {
          businessDate: t.date,
          period: periodInfo(t.period).title,
          sheet: SHEET_TITLE[t.sheet],
          product,
          [field]: reset ? ORIGINAL_FIGURE[field] : value,
        },
        },
        tx,
      );
    });
    refresh();
    return { ok: true };
  });
}

/**
 * The sheet's checkbox: take the previous shift's difference off each product's variance
 * (on) or show the plain variance (off). Saved with the sheet; refused once locked.
 */
export async function setClosingCarry(input: ClosingTarget & { carry: boolean }): Promise<ActionResult> {
  return runAction(async () => {
    const session = await assertPermission("closing");
    const t = target(input);
    if (typeof input?.carry !== "boolean") throw new UserError("Invalid request. Reload the page and try again.");
    const { closingSheets } = await dataTables();
    await withTransaction(async (tx) => {
      const rows = await tx
        .insert(closingSheets)
        .values({ businessDate: t.date, period: t.period, sheet: t.sheet, carryShortage: input.carry })
        .onConflictDoUpdate({
          target: [closingSheets.businessDate, closingSheets.period, closingSheets.sheet],
          set: { carryShortage: input.carry, updatedAt: new Date() },
          setWhere: isNull(closingSheets.lockedAt),
        })
        .returning({ id: closingSheets.id });
      if (rows.length === 0) throw lockedError(t);
      await dataAudit(
        {
        userId: session.userId,
        action: "CLOSING_CARRY",
        entityType: "closing_sheet",
        entityId: rows[0].id,
        newValue: { businessDate: t.date, period: periodInfo(t.period).title, sheet: SHEET_TITLE[t.sheet], carry: input.carry },
        },
        tx,
      );
    });
    refresh();
    return {
      ok: true,
      message: input.carry
        ? "Previous shift difference applied"
        : "Previous shift difference removed",
    };
  });
}

/**
 * The Overall sheet's checkbox: ticks or unticks the Prev. shift difference checkbox of
 * every location sheet (Gold, Lobby + Lounge, Kitchen) at once, since the overall
 * variance takes off what the location sheets take off. Locked sheets are left as they
 * were locked; refused when every sheet is locked.
 */
export async function setOverallCarry(input: { date: string; period: VistaPeriod; carry: boolean }): Promise<ActionResult> {
  return runAction(async () => {
    const session = await assertPermission("closing");
    if (!isoDateSchema.safeParse(input?.date).success || !isVistaPeriod(input?.period) || typeof input?.carry !== "boolean")
      throw new UserError("Invalid request. Reload the page and try again.");
    const { date, period, carry } = input;
    const { closingSheets } = await dataTables();
    const sheets = Object.keys(SHEET_TITLE) as UploadSheet[];
    const changed = await withTransaction(async (tx) => {
      const done: UploadSheet[] = [];
      for (const sheet of sheets) {
        const rows = await tx
          .insert(closingSheets)
          .values({ businessDate: date, period, sheet, carryShortage: carry })
          .onConflictDoUpdate({
            target: [closingSheets.businessDate, closingSheets.period, closingSheets.sheet],
            set: { carryShortage: carry, updatedAt: new Date() },
            setWhere: isNull(closingSheets.lockedAt),
          })
          .returning({ id: closingSheets.id });
        if (!rows[0]) continue;
        done.push(sheet);
        await dataAudit(
          {
            userId: session.userId,
            action: "CLOSING_CARRY",
            entityType: "closing_sheet",
            entityId: rows[0].id,
            newValue: { businessDate: date, period: periodInfo(period).title, sheet: SHEET_TITLE[sheet], carry, from: "Overall" },
          },
          tx,
        );
      }
      return done;
    });
    if (changed.length === 0)
      throw new UserError(`Every ${periodInfo(period).title.toLowerCase()} sheet is locked. Unlock a sheet to change it.`);
    refresh();
    const skipped = sheets.filter((s) => !changed.includes(s)).map((s) => SHEET_TITLE[s]);
    const base = carry ? "Previous shift difference applied" : "Previous shift difference removed";
    return {
      ok: true,
      message: skipped.length ? `${base}. ${skipped.join(" and ")} ${skipped.length === 1 ? "is locked, so it stays as it was" : "are locked, so they stay as they were"}.` : `${base} on every sheet`,
    };
  });
}

/**
 * Locks a closing sheet: its rows are kept exactly as shown (and downloaded) from now
 * on, its adjustments and Vista report can no longer change, and the staff counts of
 * its sections for the period's shift are closed, so staff can no longer edit them.
 * Needs the Vista report (the Kitchen: the Lobby report; its own is optional) and every
 * section's closing count.
 */
export async function lockClosingSheet(input: ClosingTarget): Promise<ActionResult> {
  return runAction(async () => {
    const session = await assertStockLocker();
    const t = target(input);
    const info = periodInfo(t.period);
    // Taken before the sheet is read: if it differs inside the lock, something changed meanwhile.
    const stamp = await closingStamp(t.date, t.period, t.sheet);
    const data = await getClosingPeriod(t.date, t.period);
    const loc = data.locations.find((l) => l.key === t.sheet)!;
    const name = `${SHEET_TITLE[t.sheet]} ${info.title.toLowerCase()}`;
    if (loc.lock) throw new UserError(`${name} closing is already locked.`);
    if (loc.missingReport) throw new UserError(`Upload the ${loc.missingReport} Vista report before locking.`);
    if (!loc.ready) throw new UserError(`Waiting for the ${loc.waitingFor.join(" and ")} closing count. Lock once it is submitted.`);

    const snapshot: ClosingSnapshot = {
      // Kept as shown; what the rows were worked out from is not needed once locked.
      rows: loc.rows.map((r) => ({ ...r, source: null })),
      carry: loc.carry,
      staffNames: loc.staffNames,
      counted: loc.counted,
      // The Lobby report's figures the Kitchen sheet took (they stay off the Lobby sheet).
      ...(t.sheet === "kitchen" ? { fromLobby: loc.lobbyKitchen } : {}),
      // The products the sheet lists, under their categories, so it keeps them.
      sheet: loc.groups,
    };
    const sectionIds = (await db.select({ id: sections.id }).from(sections).where(inArray(sections.slug, LOCATION_SLUGS[t.sheet]))).map(
      (s) => s.id,
    );
    const { closingSheets, stockEntries } = await dataTables();

    const closed = await withTransaction(async (tx) => {
      await serializeClosingPeriod(tx, t.date, t.period);
      // Hold the sheet's staff counts until the lock is done: edits and receipts wait (and then see them closed).
      if (sectionIds.length) {
        await tx
          .select({ id: stockEntries.id })
          .from(stockEntries)
          .where(and(eq(stockEntries.businessDate, t.date), inArray(stockEntries.sectionId, sectionIds)))
          .for("update");
      }
      await tx
        .insert(closingSheets)
        .values({ businessDate: t.date, period: t.period, sheet: t.sheet })
        .onConflictDoNothing({ target: [closingSheets.businessDate, closingSheets.period, closingSheets.sheet] });
      if ((await closingStamp(t.date, t.period, t.sheet, tx)) !== stamp) {
        refresh();
        throw new UserError(`${name} changed while it was being locked (a value, a staff count or a Vista report). Check it and lock again.`);
      }
      const locked = await tx
        .update(closingSheets)
        .set({ lockedAt: new Date(), lockedBy: session.userId, snapshot, updatedAt: new Date() })
        .where(
          and(
            eq(closingSheets.businessDate, t.date),
            eq(closingSheets.period, t.period),
            eq(closingSheets.sheet, t.sheet),
            isNull(closingSheets.lockedAt),
          ),
        )
        .returning({ id: closingSheets.id });
      if (locked.length === 0) throw new UserError(`${name} closing is already locked.`);

      // Close the staff counts (as "Close stock" does), so they match the locked sheet.
      const entries = sectionIds.length
        ? await tx
            .update(stockEntries)
            .set({ closedAt: new Date(), closedBy: session.userId, updatedAt: new Date() })
            .where(
              and(
                eq(stockEntries.businessDate, t.date),
                // Every shift whose receipts the period's sheet adds up (the full day: morning and evening).
                inArray(stockEntries.shift, [...new Set([info.shift, ...info.movementShifts])]),
                inArray(stockEntries.sectionId, sectionIds),
                eq(stockEntries.status, "COMPLETED"),
                isNull(stockEntries.closedAt),
              ),
            )
            .returning({ id: stockEntries.id, sectionId: stockEntries.sectionId })
        : [];
      const sectionNames = await tx.select({ id: sections.id, name: sections.name }).from(sections);
      const nameOf = (id: string) => sectionNames.find((s) => s.id === id)?.name ?? "";

      await dataAudit(
        [
          ...entries.map((e) => ({
            userId: session.userId,
            action: "STOCK_CLOSED" as const,
            entityType: "stock_entry" as const,
            entityId: e.id,
            newValue: { section: nameOf(e.sectionId), businessDate: t.date, by: "Stock Closing lock" },
          })),
          {
            userId: session.userId,
            action: "CLOSING_LOCKED" as const,
            entityType: "closing_sheet" as const,
            entityId: locked[0].id,
            newValue: {
              businessDate: t.date,
              period: info.title,
              sheet: SHEET_TITLE[t.sheet],
              adjusted: loc.rows.filter(changedByAdmin).length,
              short: loc.rows.filter((r) => r.variance !== null && r.variance < 0).length,
              excess: loc.rows.filter((r) => r.variance !== null && r.variance > 0).length,
            },
          },
        ],
        tx,
      );
      return entries.length;
    });

    refresh();
    return {
      ok: true,
      message: `${name} closing locked${closed ? `; ${closed} staff count${closed === 1 ? "" : "s"} closed` : ""}.`,
    };
  });
}

/** Unlocks a closing sheet so it can be adjusted again. Staff counts stay closed (reopen them from the count). */
export async function unlockClosingSheet(input: ClosingTarget): Promise<ActionResult> {
  return runAction(async () => {
    const session = await assertStockLocker();
    const t = target(input);
    const { closingSheets } = await dataTables();
    await withTransaction(async (tx) => {
      const rows = await tx
        .update(closingSheets)
        .set({ lockedAt: null, lockedBy: null, snapshot: null, updatedAt: new Date() })
        .where(
          and(
            eq(closingSheets.businessDate, t.date),
            eq(closingSheets.period, t.period),
            eq(closingSheets.sheet, t.sheet),
            isNotNull(closingSheets.lockedAt),
          ),
        )
        .returning({ id: closingSheets.id });
      if (rows.length === 0) throw new UserError("This closing is not locked.");
      await dataAudit(
        {
        userId: session.userId,
        action: "CLOSING_UNLOCKED",
        entityType: "closing_sheet",
        entityId: rows[0].id,
        newValue: { businessDate: t.date, period: periodInfo(t.period).title, sheet: SHEET_TITLE[t.sheet] },
        },
        tx,
      );
    });
    refresh();
    return { ok: true, message: "Closing unlocked" };
  });
}
