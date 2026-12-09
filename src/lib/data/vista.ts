import "server-only";
import { db } from "@/db";
import { products } from "@/db/schema";
import { getSections } from "@/lib/data/sections";
import { getEntriesWithItems } from "@/lib/data/stock";
import { VISTA_PRODUCTS, vistaKey } from "@/lib/vista-products";
import {
  closingTotals,
  type ClosingTotals,
  type FilledVistaSheet,
  fillVistaSheet,
  VISTA_SHEETS,
  type VistaSheetKey,
} from "@/lib/vista-sheet";

/** Product id → name, for products whose name is on the Vista sheet. */
async function vistaProductNames(): Promise<Map<string, string>> {
  const onSheet = new Set(VISTA_PRODUCTS.map(vistaKey));
  const rows = await db
    .select({ id: products.id, name: products.productName })
    .from(products);
  return new Map(
    rows
      .filter((r) => onSheet.has(vistaKey(r.name)))
      .map((r) => [r.id, r.name]),
  );
}

/** The Vista sheets for a business date, filled from the latest closing counts. */
export async function getVistaSheets(
  date: string,
  keys: VistaSheetKey[] = VISTA_SHEETS.map((s) => s.key),
): Promise<FilledVistaSheet[]> {
  const [sections, entries, productNames] = await Promise.all([
    getSections(),
    getEntriesWithItems(date, date),
    vistaProductNames(),
  ]);
  return keys.map((key) =>
    fillVistaSheet({ key, date, sections, entries, productNames }),
  );
}

/**
 * The summed closing counts of a sheet's sections, keyed by product name, for
 * filling an uploaded Vista sheet. Any product (by its current name) can match a row.
 */
export async function getClosingTotals(date: string, key: VistaSheetKey): Promise<ClosingTotals & { names: Map<string, string> }> {
  const [sections, entries, rows] = await Promise.all([
    getSections(),
    getEntriesWithItems(date, date),
    db.select({ id: products.id, name: products.productName }).from(products),
  ]);
  const productNames = new Map(rows.map((r) => [r.id, r.name]));
  const totals = closingTotals({ key, sections, entries, productNames });
  return { ...totals, names: new Map(rows.map((r) => [vistaKey(r.name), r.name])) };
}
