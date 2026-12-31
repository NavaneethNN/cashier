import "server-only";
import { and, asc, between, count, desc, eq, ilike, inArray, or, sql } from "drizzle-orm";
import { db } from "@kg/db";
import { dataTables, isTestMode } from "@kg/core/test-mode";
import { type DataTables, sections, stockEntries, stockEntryItems, type StockEntryStatus, users } from "@kg/db/schema";
import { toNumber } from "@kg/core/quantity";
import type { CountShift } from "@/lib/count-shift";
import { COUNT_EDIT_ACTIONS, type CountEdit, lastEditAfterSubmit } from "@/lib/closing-edits";

export type EntryItem = {
  id: string;
  productId: string;
  productName: string;
  unit: string;
  displayOrder: number;
  /** Null when the opening was not counted (it is optional). */
  opening: number | null;
  adjustment: number;
  closing: number | null;
  openingCountedBy: string | null;
  closingCountedBy: string | null;
};

export type Entry = {
  id: string;
  sectionId: string;
  businessDate: string;
  shift: CountShift;
  status: StockEntryStatus;
  openingStaffName: string | null;
  closingStaffName: string | null;
  openingSubmittedAt: Date | null;
  closingSubmittedAt: Date | null;
  closedAt: Date | null;
  updatedAt: Date;
  items: EntryItem[];
};

type ItemRow = typeof stockEntryItems.$inferSelect;
type EntryRow = typeof stockEntries.$inferSelect & { items: ItemRow[] };

const itemOrder = (items: DataTables["stockEntryItems"]) => [asc(items.displayOrder), asc(items.productName)];

/** Relational queries on the current mode's stock entries (both sets have the same shape). */
async function entryQuery() {
  return (await isTestMode()) ? (db.query.testStockEntries as unknown as typeof db.query.stockEntries) : db.query.stockEntries;
}

function mapEntry(row: EntryRow): Entry {
  return {
    id: row.id,
    sectionId: row.sectionId,
    businessDate: row.businessDate,
    shift: row.shift as CountShift,
    status: row.status,
    openingStaffName: row.openingStaffName,
    closingStaffName: row.closingStaffName,
    openingSubmittedAt: row.openingSubmittedAt,
    closingSubmittedAt: row.closingSubmittedAt,
    closedAt: row.closedAt,
    updatedAt: row.updatedAt,
    items: row.items.map((i) => ({
      id: i.id,
      productId: i.productId,
      productName: i.productName,
      unit: i.unit,
      displayOrder: i.displayOrder,
      opening: toNumber(i.openingQuantity),
      adjustment: toNumber(i.adjustmentQuantity) ?? 0,
      closing: toNumber(i.closingQuantity),
      openingCountedBy: i.openingCountedBy,
      closingCountedBy: i.closingCountedBy,
    })),
  };
}

/** A section's count for one business date and shift, with items in counted order. */
export async function getEntry(sectionId: string, businessDate: string, shift: CountShift): Promise<Entry | null> {
  const { stockEntries, stockEntryItems } = await dataTables();
  const row = await (
    await entryQuery()
  ).findFirst({
    where: and(eq(stockEntries.sectionId, sectionId), eq(stockEntries.businessDate, businessDate), eq(stockEntries.shift, shift)),
    with: { items: { orderBy: itemOrder(stockEntryItems) } },
  });
  return row ? mapEntry(row) : null;
}

export async function getEntryById(id: string): Promise<Entry | null> {
  const { stockEntries, stockEntryItems } = await dataTables();
  const row = await (
    await entryQuery()
  ).findFirst({
    where: eq(stockEntries.id, id),
    with: { items: { orderBy: itemOrder(stockEntryItems) } },
  });
  return row ? mapEntry(row) : null;
}

/** Full entries (with items) for a date range, optionally limited to some sections. */
export async function getEntriesWithItems(from: string, to: string, sectionIds?: string[]): Promise<Entry[]> {
  const { stockEntries, stockEntryItems } = await dataTables();
  const rows = await (
    await entryQuery()
  ).findMany({
    where: and(between(stockEntries.businessDate, from, to), sectionIds ? inArray(stockEntries.sectionId, sectionIds) : undefined),
    with: { items: { orderBy: itemOrder(stockEntryItems) } },
    orderBy: [asc(stockEntries.businessDate), asc(stockEntries.shift)],
  });
  return rows.map(mapEntry);
}

export type EntrySummary = {
  id: string;
  sectionId: string;
  businessDate: string;
  shift: CountShift;
  status: StockEntryStatus;
  openingStaffName: string | null;
  closingStaffName: string | null;
  openingSubmittedAt: Date | null;
  closingSubmittedAt: Date | null;
  closedAt: Date | null;
  itemCount: number;
  closedCount: number;
  /** The latest staff edit or admin correction made after the closing was submitted. */
  lastEdit: CountEdit | null;
};

/**
 * The latest change logged for each entry (staff edit or admin correction) and who made it.
 * Pair with lastEditAfterSubmit: a change from before the closing was submitted is not an edit of it.
 */
export async function getLatestCountEdits(entryIds: string[]): Promise<Map<string, CountEdit>> {
  if (entryIds.length === 0) return new Map();
  const { auditLogs } = await dataTables();
  const rows = await db
    .selectDistinctOn([auditLogs.entityId], {
      entryId: auditLogs.entityId,
      at: auditLogs.createdAt,
      // Staff edits log the name they signed in with; corrections are the admin's own.
      by: sql<string | null>`coalesce(${auditLogs.newValue} ->> 'staffName', ${users.fullName})`,
    })
    .from(auditLogs)
    .leftJoin(users, eq(users.id, auditLogs.userId))
    .where(and(eq(auditLogs.entityType, "stock_entry"), inArray(auditLogs.entityId, entryIds), inArray(auditLogs.action, [...COUNT_EDIT_ACTIONS])))
    .orderBy(auditLogs.entityId, desc(auditLogs.createdAt));
  return new Map(rows.filter((r) => r.entryId).map((r) => [r.entryId!, { at: r.at, by: r.by }]));
}

/** Lightweight per-entry summaries (no item rows) for dashboards and report lists. */
export async function getEntrySummaries(from: string, to: string, sectionId?: string): Promise<EntrySummary[]> {
  const { stockEntries, stockEntryItems } = await dataTables();
  const rows = await db
    .select({
      id: stockEntries.id,
      sectionId: stockEntries.sectionId,
      businessDate: stockEntries.businessDate,
      shift: stockEntries.shift,
      status: stockEntries.status,
      openingStaffName: stockEntries.openingStaffName,
      closingStaffName: stockEntries.closingStaffName,
      openingSubmittedAt: stockEntries.openingSubmittedAt,
      closingSubmittedAt: stockEntries.closingSubmittedAt,
      closedAt: stockEntries.closedAt,
      itemCount: count(stockEntryItems.id),
      closedCount: count(stockEntryItems.closingQuantity),
    })
    .from(stockEntries)
    .leftJoin(stockEntryItems, eq(stockEntryItems.stockEntryId, stockEntries.id))
    .where(and(between(stockEntries.businessDate, from, to), sectionId ? eq(stockEntries.sectionId, sectionId) : undefined))
    .groupBy(stockEntries.id)
    .orderBy(desc(stockEntries.businessDate));
  const edits = await getLatestCountEdits(rows.filter((r) => r.closingSubmittedAt).map((r) => r.id));
  return rows.map((r) => {
    const edit = edits.get(r.id);
    return { ...r, shift: r.shift as CountShift, lastEdit: lastEditAfterSubmit(r.closingSubmittedAt, edit ? [edit] : []) };
  });
}

export type ActivityRow = {
  entryId: string;
  businessDate: string;
  shift: CountShift;
  sectionName: string;
  kind: "Opening" | "Closing";
  staffName: string;
  submittedAt: Date;
};

/** Every opening/closing submission in a range, newest first, as a flat activity feed. */
export async function getStaffActivity(from: string, to: string, opts: { sectionId?: string; staffName?: string } = {}): Promise<ActivityRow[]> {
  const { stockEntries } = await dataTables();
  const name = opts.staffName ? `%${opts.staffName.replace(/[%_\\]/g, "\\$&")}%` : null;
  const rows = await db
    .select({
      entryId: stockEntries.id,
      businessDate: stockEntries.businessDate,
      shift: stockEntries.shift,
      sectionName: sections.name,
      openingStaffName: stockEntries.openingStaffName,
      closingStaffName: stockEntries.closingStaffName,
      openingSubmittedAt: stockEntries.openingSubmittedAt,
      closingSubmittedAt: stockEntries.closingSubmittedAt,
    })
    .from(stockEntries)
    .innerJoin(sections, eq(sections.id, stockEntries.sectionId))
    .where(
      and(
        between(stockEntries.businessDate, from, to),
        opts.sectionId ? eq(stockEntries.sectionId, opts.sectionId) : undefined,
        name ? or(ilike(stockEntries.openingStaffName, name), ilike(stockEntries.closingStaffName, name)) : undefined,
      ),
    )
    .orderBy(desc(stockEntries.businessDate));

  const needle = opts.staffName?.toLowerCase();
  const feed: ActivityRow[] = [];
  for (const r of rows) {
    const base = { entryId: r.entryId, businessDate: r.businessDate, shift: r.shift as CountShift, sectionName: r.sectionName };
    if (r.openingStaffName && r.openingSubmittedAt && (!needle || r.openingStaffName.toLowerCase().includes(needle))) {
      feed.push({ ...base, kind: "Opening", staffName: r.openingStaffName, submittedAt: r.openingSubmittedAt });
    }
    if (r.closingStaffName && r.closingSubmittedAt && (!needle || r.closingStaffName.toLowerCase().includes(needle))) {
      feed.push({ ...base, kind: "Closing", staffName: r.closingStaffName, submittedAt: r.closingSubmittedAt });
    }
  }
  return feed.sort((a, b) => b.submittedAt.getTime() - a.submittedAt.getTime());
}
