import "server-only";
import { and, between, eq } from "drizzle-orm";
import { db } from "@kg/db";
import { dataTables } from "@kg/core/test-mode";
import type { DataTables } from "@kg/db/schema";
import type { CountShift } from "@/lib/count-shift";
import { toNumber } from "@kg/core/quantity";

/** A product's receipt and rejection (wastage) at a section in one shift. */
export type Movement = {
  sectionId: string;
  shift: CountShift;
  productId: string;
  productName: string;
  receipt: number | null;
  rejection: number | null;
  enteredBy: string;
  updatedAt: Date;
};

/** The columns read, from either set of tables. */
const columnsOf = (stockMovements: DataTables["stockMovements"]) => ({
  sectionId: stockMovements.sectionId,
  shift: stockMovements.shift,
  productId: stockMovements.productId,
  productName: stockMovements.productName,
  receipt: stockMovements.receipt,
  rejection: stockMovements.rejection,
  enteredBy: stockMovements.enteredBy,
  updatedAt: stockMovements.updatedAt,
});

const map = (r: {
  sectionId: string;
  shift: string;
  productId: string;
  productName: string;
  receipt: string | null;
  rejection: string | null;
  enteredBy: string;
  updatedAt: Date;
}): Movement => ({
  ...r,
  shift: r.shift as CountShift,
  receipt: toNumber(r.receipt),
  rejection: toNumber(r.rejection),
});

/** Every receipt and rejection entered on a business date (all sections and shifts). */
export async function getMovementsForDate(businessDate: string): Promise<Movement[]> {
  const { stockMovements } = await dataTables();
  const rows = await db.select(columnsOf(stockMovements)).from(stockMovements).where(eq(stockMovements.businessDate, businessDate));
  return rows.map(map);
}

/** Receipts and rejections over a date range (inclusive), with their dates. */
export async function getMovementsBetween(from: string, to: string): Promise<(Movement & { businessDate: string })[]> {
  const { stockMovements } = await dataTables();
  const rows = await db
    .select({ ...columnsOf(stockMovements), businessDate: stockMovements.businessDate })
    .from(stockMovements)
    .where(between(stockMovements.businessDate, from, to));
  return rows.map((r) => ({ ...map(r), businessDate: r.businessDate }));
}

/** One section's receipts and rejections in one shift. */
export async function getSectionMovements(
  sectionId: string,
  businessDate: string,
  shift: CountShift,
): Promise<Movement[]> {
  const { stockMovements } = await dataTables();
  const rows = await db
    .select(columnsOf(stockMovements))
    .from(stockMovements)
    .where(
      and(
        eq(stockMovements.sectionId, sectionId),
        eq(stockMovements.businessDate, businessDate),
        eq(stockMovements.shift, shift),
      ),
    );
  return rows.map(map);
}

/** Who entered a section's receipts last, and when; null when nothing is entered. */
export function lastEntry(movements: Movement[]): { by: string; at: Date } | null {
  let last: Movement | null = null;
  for (const m of movements) if (!last || m.updatedAt > last.updatedAt) last = m;
  return last ? { by: last.enteredBy, at: last.updatedAt } : null;
}
