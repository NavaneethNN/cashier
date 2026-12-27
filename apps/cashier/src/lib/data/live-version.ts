import "server-only";
import { sql } from "drizzle-orm";
import { db } from "@kg/db";
import { appSettings, productCategories, products, sectionProducts, sections } from "@kg/db/schema";
import { liveSheets } from "@/lib/closing-live";
import { dataTables, TEST_MODE_KEY } from "@kg/core/test-mode";
import { addDays } from "@kg/core/dates";
import { OPERATION_MODE_KEY, SHIFT_PRODUCTS_KEY } from "@/lib/operation-mode";
import type { VistaPeriod } from "@/lib/vista-period";

/*
 * The version of what a live page shows, which the page checks every few seconds (see
 * packages/ui/src/hooks/use-live-version.ts): when it is not the version the page was rendered with,
 * the page refreshes. One query, one round trip.
 *
 * A data row counts by its id and its xmin, PostgreSQL's number of the transaction that last
 * wrote it, so every insert, change or removal gives a new version, whatever code made it,
 * even when two writes commit out of order (a "latest updated_at" can miss the earlier one),
 * and without reading the rows' contents. Sections and products count by the columns the
 * pages use only (staff reordering their counting list changes nothing on these pages).
 *
 * Read the version BEFORE the page's data: a change made while the page is being worked out is
 * then in the data but not in the version, so the next check refreshes once more; read after,
 * the change could be in the version but not the data, and never show.
 */

/** Test mode switching (a page then shows the other tables), and the operation and its split. */
const settingsPart = (keys: string[]) => sql`
  (SELECT coalesce(string_agg(row(s.key, s.xmin)::text, ',' ORDER BY s.key), '')
     FROM ${appSettings} s WHERE s.key IN (${sql.join(
       keys.map((k) => sql`${k}`),
       sql`, `,
     )}))`;

/** Section names and which are active (in the sheets' and counts' order and titles). */
const sectionsPart = sql`
  (SELECT coalesce(string_agg(row(x.id, x.name, x.slug, x.is_active, x.counts_stock)::text, ',' ORDER BY x.id), '') FROM ${sections} x)`;

/**
 * The Stock Closing page of a date and period (every tab: the location sheets, Overall and the
 * staff counts). It reads the counts of the date and the day before (openings carry forward
 * from closing counts), their receipts and rejections, the physical openings of the date, the
 * Vista uploads and closing sheets (changes, checkbox, lock) of its period and of the previous
 * shifts in Prev. shift difference, the operation and its split, test mode, and the sections and
 * products (names, and which products each section holds).
 */
export async function closingPageVersion(date: string, period: VistaPeriod): Promise<string> {
  const { stockEntries, stockEntryItems, stockMovements, vistaUploads, closingSheets, physicalOpenings } = await dataTables();
  const from = addDays(date, -1);
  const sheets = sql.join(
    liveSheets(date, period).map((s) => sql`(${s.date}::date, ${s.period}::text)`),
    sql`, `,
  );
  const { rows } = await db.execute<{ version: string }>(sql`
    SELECT md5(concat_ws('|',
      (SELECT coalesce(string_agg(row(e.id, e.xmin)::text, ',' ORDER BY e.id), '')
         FROM ${stockEntries} e WHERE e.business_date BETWEEN ${from}::date AND ${date}::date),
      (SELECT coalesce(string_agg(row(i.id, i.xmin)::text, ',' ORDER BY i.id), '')
         FROM ${stockEntryItems} i JOIN ${stockEntries} e ON e.id = i.stock_entry_id
         WHERE e.business_date BETWEEN ${from}::date AND ${date}::date),
      (SELECT coalesce(string_agg(row(m.section_id, m.shift, m.product_id, m.xmin)::text, ',' ORDER BY m.section_id, m.shift, m.product_id), '')
         FROM ${stockMovements} m WHERE m.business_date BETWEEN ${from}::date AND ${date}::date),
      (SELECT coalesce(string_agg(row(v.id, v.xmin)::text, ',' ORDER BY v.id), '')
         FROM ${vistaUploads} v WHERE (v.business_date, v.period::text) IN (${sheets})),
      (SELECT coalesce(string_agg(row(c.id, c.xmin)::text, ',' ORDER BY c.id), '')
         FROM ${closingSheets} c WHERE (c.business_date, c.period::text) IN (${sheets})),
      (SELECT coalesce(string_agg(row(o.id, o.xmin)::text, ',' ORDER BY o.id), '')
         FROM ${physicalOpenings} o WHERE o.business_date = ${date}::date),
      ${settingsPart([OPERATION_MODE_KEY, SHIFT_PRODUCTS_KEY, TEST_MODE_KEY])},
      ${sectionsPart},
      (SELECT coalesce(string_agg(row(p.id, p.product_name, p.is_active, p.category_id, p.category_order)::text, ',' ORDER BY p.id), '') FROM ${products} p),
      (SELECT coalesce(string_agg(row(pc.id, pc.name, pc.display_order)::text, ',' ORDER BY pc.id), '') FROM ${productCategories} pc),
      (SELECT coalesce(string_agg(row(sp.section_id, sp.product_id, sp.is_active)::text, ',' ORDER BY sp.section_id, sp.product_id), '')
         FROM ${sectionProducts} sp)
    )) AS version
  `);
  return rows[0].version;
}

/** One staff count's page: the count and its products, its history, test mode and the section names. */
export async function stockEntryVersion(entryId: string): Promise<string> {
  const { stockEntries, stockEntryItems, auditLogs } = await dataTables();
  const { rows } = await db.execute<{ version: string }>(sql`
    SELECT md5(concat_ws('|',
      (SELECT coalesce(string_agg(row(e.id, e.xmin)::text, ','), '') FROM ${stockEntries} e WHERE e.id = ${entryId}::uuid),
      (SELECT coalesce(string_agg(row(i.id, i.xmin)::text, ',' ORDER BY i.id), '')
         FROM ${stockEntryItems} i WHERE i.stock_entry_id = ${entryId}::uuid),
      (SELECT coalesce(string_agg(a.id::text, ',' ORDER BY a.id), '')
         FROM ${auditLogs} a WHERE a.entity_type = 'stock_entry' AND a.entity_id = ${entryId}),
      ${settingsPart([TEST_MODE_KEY])},
      ${sectionsPart}
    )) AS version
  `);
  return rows[0].version;
}
