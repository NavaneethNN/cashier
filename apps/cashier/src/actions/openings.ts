"use server";

import { and, eq, inArray, isNotNull } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";
import { atomic, db, withTransaction } from "@kg/db";
import { appSettings, products, sectionProducts, sections } from "@kg/db/schema";
import { type ActionResult, runAction, UserError } from "@kg/core/action";
import { audit, auditStatement, dataAudit } from "@kg/core/audit";
import { assertPermission } from "@/lib/auth/dal";
import { isCountShift, SHIFT_LABEL, type CountShift } from "@/lib/count-shift";
import { serializeClosingPeriod } from "@/lib/data/closing";
import { dataTables } from "@kg/core/test-mode";
import { getOperationMode, getStockPlan, locationOf, OPENING_SLUGS } from "@/lib/data/openings";
import { getBusinessDate } from "@kg/core/dates";
import {
  commonOn,
  isOperationMode,
  OPERATION_MODE_KEY,
  OPERATION_MODE_LABEL,
  planPeriodsUsingOpening,
  readCommonHistory,
  SHIFT_PRODUCTS_KEY,
  withCommonChange,
  withModeChange,
} from "@/lib/operation-mode";
import { readOpeningFigures } from "@/lib/physical-opening";
import { normalizeExpression, parseQuantity } from "@kg/core/quantity";
import { isoDateSchema } from "@/lib/validation";
import { vistaKey } from "@/lib/vista-products";
import { catalogKeys } from "@/lib/catalog";
import { getCatalog } from "@/lib/data/catalog";

type OpeningTarget = { date: string; sectionId: string; shift: CountShift };

const TITLE: Record<string, string> = { gold: "Gold", "lobby-lounge": "Lobby + Lounge", kitchen: "Kitchen" };

/** The section (one whose opening is entered) and its location sheet, or a refusal. */
async function target(input: unknown): Promise<OpeningTarget & { name: string; slug: string; location: string }> {
  const t = (input ?? {}) as Partial<OpeningTarget>;
  if (!isoDateSchema.safeParse(t.date).success || !isCountShift(t.shift) || !z.uuid().safeParse(t.sectionId).success)
    throw new UserError("Invalid request. Reload the page and try again.");
  if (t.date! > getBusinessDate()) throw new UserError("You can't enter an opening for a future date.");
  const [section] = await db
    .select({ name: sections.name, slug: sections.slug, isActive: sections.isActive })
    .from(sections)
    .where(eq(sections.id, t.sectionId!));
  const location = section ? locationOf(section.slug) : null;
  if (!section || !section.isActive || !OPENING_SLUGS.includes(section.slug) || !location) throw new UserError("This section has no physical opening.");
  return { date: t.date!, sectionId: t.sectionId!, shift: t.shift, name: section.name, slug: section.slug, location };
}

/**
 * Inside the transaction: waits for the closing sheets that use this opening (as locking
 * and uploads do), then refuses when one of them is locked.
 */
async function assertOpen(tx: Parameters<Parameters<typeof withTransaction>[0]>[0], t: OpeningTarget & { name: string; location: string }) {
  const periods = planPeriodsUsingOpening(await getStockPlan(t.date), t.shift);
  for (const p of periods) await serializeClosingPeriod(tx, t.date, p);
  const { closingSheets } = await dataTables();
  const locked = await tx
    .select({ period: closingSheets.period })
    .from(closingSheets)
    .where(
      and(
        eq(closingSheets.businessDate, t.date),
        eq(closingSheets.sheet, t.location),
        inArray(closingSheets.period, periods),
        isNotNull(closingSheets.lockedAt),
      ),
    );
  if (locked.length > 0)
    throw new UserError(
      `The ${TITLE[t.location]} closing that uses this opening is locked, so the ${t.name} ${SHIFT_LABEL[t.shift].toLowerCase()} opening can't change. Ask the admin to unlock it first.`,
    );
}

const MAX_FIGURE = 200;

/**
 * Saves a section's physical opening for a date and shift (the store person, the admin or
 * a duty officer): `figures` is product id → quantity as typed (sums such as 10+2 allowed;
 * blank: not counted). Only the section's products on the Stock Closing Sheet. `base`: the
 * saved version the form was opened on (null: nothing saved yet), so a change made
 * meanwhile on another device is never overwritten unseen. Refused once a closing sheet
 * that uses the opening is locked.
 */
export async function saveOpening(input: OpeningTarget & { figures: Record<string, string>; base: string | null }): Promise<ActionResult> {
  return runAction(async () => {
    const session = await assertPermission("opening");
    const t = await target(input);
    const raw = input?.figures;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new UserError("Invalid request. Reload the page and try again.");
    const onSheet = new Set(catalogKeys(await getCatalog()));
    const allowed = await db
      .select({ id: products.id, name: products.productName })
      .from(sectionProducts)
      .innerJoin(products, eq(products.id, sectionProducts.productId))
      .where(and(eq(sectionProducts.sectionId, t.sectionId), eq(sectionProducts.isActive, true), eq(products.isActive, true)));
    const names = new Map(allowed.filter((p) => onSheet.has(vistaKey(p.name))).map((p) => [p.id, p.name]));
    const figures: Record<string, number> = {};
    const errors: Record<string, string> = {};
    for (const [id, value] of Object.entries(raw)) {
      if (!names.has(id)) throw new UserError("A product is no longer in this section. Reload the page and try again.");
      if (typeof value !== "string" || value.length > MAX_FIGURE) throw new UserError("Invalid request. Reload the page and try again.");
      const text = normalizeExpression(value).replace(/^=/, "");
      if (text === "") continue;
      const parsed = parseQuantity(text);
      if (parsed.ok) figures[id] = parsed.value;
      else errors[id] = parsed.error;
    }
    if (Object.keys(errors).length) throw new UserError("Please correct the highlighted figures.", errors);
    // An empty save would hide the figures carried forward from the closing count for good.
    if (Object.keys(figures).length === 0) throw new UserError("Enter at least one figure before saving.");
    const base = typeof input.base === "string" ? input.base : null;
    const { physicalOpenings } = await dataTables();

    const result = await withTransaction(async (tx) => {
      await assertOpen(tx, t);
      const where = and(
        eq(physicalOpenings.businessDate, t.date),
        eq(physicalOpenings.sectionId, t.sectionId),
        eq(physicalOpenings.shift, t.shift),
      );
      const [current] = await tx
        .select({ id: physicalOpenings.id, figures: physicalOpenings.figures, at: physicalOpenings.updatedAt, by: physicalOpenings.enteredByName })
        .from(physicalOpenings)
        .where(where)
        .for("update");
      if ((current ? current.at.toISOString() : null) !== base)
        throw new UserError(
          `${current?.by ?? "Someone"} changed the ${t.name} ${SHIFT_LABEL[t.shift].toLowerCase()} opening meanwhile. Reload to see it, then save again.`,
        );
      const before = current ? readOpeningFigures(current.figures) : new Map<string, number>();
      const changed = [...new Set([...before.keys(), ...Object.keys(figures)])].filter((id) => before.get(id) !== figures[id]).length;
      if (current && changed === 0) return { id: current.id, changed: 0, same: true };
      const values = { figures, enteredBy: session.userId, enteredByName: session.fullName, updatedAt: new Date() };
      const [row] = current
        ? await tx.update(physicalOpenings).set(values).where(eq(physicalOpenings.id, current.id)).returning({ id: physicalOpenings.id })
        : await tx
            .insert(physicalOpenings)
            .values({ businessDate: t.date, sectionId: t.sectionId, shift: t.shift, ...values })
            .returning({ id: physicalOpenings.id });
      const named = (m: Map<string, number> | Record<string, number>) =>
        Object.fromEntries([...(m instanceof Map ? m : Object.entries(m))].map(([id, q]) => [names.get(id) ?? id, q]));
      await dataAudit(
        {
          userId: session.userId,
          action: "OPENING_SAVED",
          entityType: "physical_opening",
          entityId: row.id,
          oldValue: current ? named(before) : null,
          newValue: {
            businessDate: t.date,
            section: t.name,
            shift: SHIFT_LABEL[t.shift],
            products: Object.keys(figures).length,
            changed,
            figures: named(figures),
          },
        },
        tx,
      );
      return { id: row.id, changed, same: false };
    });
    refresh();
    if (result.same) return { ok: true, message: "Nothing changed" };
    return { ok: true, message: `${t.name} ${SHIFT_LABEL[t.shift].toLowerCase()} opening saved` };
  });
}

/** Removes a saved opening, so the sheet goes back to the figures carried forward from the closing count. */
export async function clearOpening(input: OpeningTarget & { base: string | null }): Promise<ActionResult> {
  return runAction(async () => {
    const session = await assertPermission("opening");
    const t = await target(input);
    const { physicalOpenings } = await dataTables();
    const named = new Map(
      (await db.select({ id: products.id, name: products.productName }).from(products)).map((p) => [p.id, p.name]),
    );
    const cleared = await withTransaction(async (tx) => {
      await assertOpen(tx, t);
      const [current] = await tx
        .select({ id: physicalOpenings.id, at: physicalOpenings.updatedAt, figures: physicalOpenings.figures })
        .from(physicalOpenings)
        .where(and(eq(physicalOpenings.businessDate, t.date), eq(physicalOpenings.sectionId, t.sectionId), eq(physicalOpenings.shift, t.shift)))
        .for("update");
      if (!current) return false;
      if (current.at.toISOString() !== input?.base) throw new UserError("This opening changed meanwhile. Reload to see it.");
      await tx.delete(physicalOpenings).where(eq(physicalOpenings.id, current.id));
      await dataAudit(
        {
          userId: session.userId,
          action: "OPENING_CLEARED",
          entityType: "physical_opening",
          entityId: current.id,
          oldValue: Object.fromEntries([...readOpeningFigures(current.figures)].map(([id, q]) => [named.get(id) ?? id, q])),
          newValue: { businessDate: t.date, section: t.name, shift: SHIFT_LABEL[t.shift] },
        },
        tx,
      );
      return true;
    });
    refresh();
    if (!cleared) return { ok: true, message: "Nothing was saved for this opening" };
    return { ok: true, message: `${t.name} ${SHIFT_LABEL[t.shift].toLowerCase()} opening cleared` };
  });
}

/**
 * Admin → Settings → Stock operation: shift-wise (Operation 1) or day-wise (Operation 2),
 * from today's business date on. Earlier days keep the mode they had, so their sheets,
 * carried openings and Prev. shift difference do not change.
 */
export async function setOperationMode(input: { mode: string }): Promise<ActionResult> {
  return runAction(async () => {
    const session = await assertPermission("settings");
    const mode = input?.mode;
    if (!isOperationMode(mode)) throw new UserError("Choose Operation 1 or Operation 2.");
    const current = await getOperationMode();
    if (current.mode === mode) return { ok: true };
    const from = getBusinessDate();
    const value = { mode, since: new Date().toISOString(), byName: session.fullName, history: withModeChange(current.history, mode, from) };
    await atomic([
      db
        .insert(appSettings)
        .values({ key: OPERATION_MODE_KEY, value, updatedBy: session.userId })
        .onConflictDoUpdate({ target: appSettings.key, set: { value, updatedBy: session.userId, updatedAt: new Date() } }),
      auditStatement({
        userId: session.userId,
        action: "OPERATION_MODE_SET",
        entityType: "settings",
        entityId: OPERATION_MODE_KEY,
        newValue: { mode, label: OPERATION_MODE_LABEL[mode], from },
      }),
    ]);
    refresh();
    return { ok: true, message: `Stock operation: ${OPERATION_MODE_LABEL[mode]}, from today` };
  });
}

/**
 * Physical opening → Shift products (Operation 2): the Stock Closing products common to both
 * shifts (`common`, by vistaKey); every other product is separate per shift. The store person,
 * the admin or a duty officer; from today's business date on, so earlier days keep the split
 * they had. `base`: when the split the form was opened on was saved (null: never), so a
 * change made meanwhile on another device is never overwritten unseen.
 */
export async function setShiftProducts(input: { common: string[]; base: string | null }): Promise<ActionResult> {
  return runAction(async () => {
    const session = await assertPermission("opening");
    const raw = input?.common;
    const catalog = await getCatalog();
    const keys = catalogKeys(catalog);
    const known = new Set(keys);
    if (!Array.isArray(raw) || raw.length > keys.length || raw.some((k) => typeof k !== "string"))
      throw new UserError("Invalid request. Reload the page and try again.");
    if (raw.some((k) => !known.has(k))) throw new UserError("A product is no longer on the Stock Closing Sheet. Reload the page and try again.");
    const common = keys.filter((k) => raw.includes(k));
    const base = typeof input.base === "string" ? input.base : null;
    const from = getBusinessDate();
    const nameOf = new Map(catalog.products.map((n) => [vistaKey(n), n]));
    const changedMeanwhile = (by: unknown) =>
      new UserError(`${typeof by === "string" ? by : "Someone"} changed the shift products meanwhile. Reload to see them, then save again.`);

    const saved = await withTransaction(async (tx) => {
      const [row] = await tx.select({ value: appSettings.value }).from(appSettings).where(eq(appSettings.key, SHIFT_PRODUCTS_KEY)).for("update");
      const v = (row?.value ?? {}) as { since?: unknown; byName?: unknown };
      if ((typeof v.since === "string" ? v.since : null) !== base) throw changedMeanwhile(v.byName);
      const history = readCommonHistory(row?.value, null);
      const before = commonOn(history, from);
      const nowCommon = common.filter((k) => !before.has(k));
      const nowSeparate = [...before].filter((k) => known.has(k) && !common.includes(k));
      if (nowCommon.length === 0 && nowSeparate.length === 0) return false;
      const value = { since: new Date().toISOString(), byName: session.fullName, history: withCommonChange(history, common, from) };
      if (row) await tx.update(appSettings).set({ value, updatedBy: session.userId, updatedAt: new Date() }).where(eq(appSettings.key, SHIFT_PRODUCTS_KEY));
      else {
        // Two first saves at once: the second finds the row and is refused, never overwriting the first.
        const inserted = await tx
          .insert(appSettings)
          .values({ key: SHIFT_PRODUCTS_KEY, value, updatedBy: session.userId })
          .onConflictDoNothing()
          .returning({ key: appSettings.key });
        if (inserted.length === 0) throw changedMeanwhile(null);
      }
      await audit(
        {
          userId: session.userId,
          action: "SHIFT_PRODUCTS_SET",
          entityType: "settings",
          entityId: SHIFT_PRODUCTS_KEY,
          oldValue: { common: [...before].map((k) => nameOf.get(k) ?? k) },
          newValue: {
            from,
            common: common.length,
            separate: keys.length - common.length,
            nowCommon: nowCommon.map((k) => nameOf.get(k) ?? k),
            nowSeparate: nowSeparate.map((k) => nameOf.get(k) ?? k),
          },
        },
        tx,
      );
      return true;
    });
    refresh();
    return { ok: true, message: saved ? "Shift products saved, from today" : "Nothing changed" };
  });
}
