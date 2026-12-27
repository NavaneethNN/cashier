import "server-only";
import { cache } from "react";
import { eq } from "drizzle-orm";
import { db } from "@kg/db";
import { appSettings, type DataTables, REAL_TABLES, TEST_TABLES } from "@kg/db/schema";

/*
 * Test mode (Admin → Test Mode). While it is on:
 *  - every staff member can count any active section at any time (they pick
 *    it themselves), and declare cash & card at any time;
 *  - the screens and workflow are the same as live, but everything entered
 *    (counts, receipts and rejections, Vista uploads, cash & card and its
 *    audit trail) goes to the `test` schema's copy of those tables, and the
 *    admin's reports read from there too. Real data is never touched, and the
 *    test data can be deleted in one go.
 * Accounts, sections, products, shifts, the roster and duty sheets are shared.
 *
 * Read once per request (not cached across requests), so no server ever acts
 * on a stale mode.
 */

export type TestMode = { enabled: boolean; since: string | null; byName: string | null };

export const TEST_MODE_KEY = "test_mode";

export const getTestMode = cache(async (): Promise<TestMode> => {
  const [row] = await db.select({ value: appSettings.value }).from(appSettings).where(eq(appSettings.key, TEST_MODE_KEY));
  const v = (row?.value ?? {}) as Partial<TestMode>;
  return { enabled: v.enabled === true, since: v.since ?? null, byName: v.byName ?? null };
});

export const isTestMode = async () => (await getTestMode()).enabled;

/** The data tables for the current mode: real, or test mode's copy. */
export async function dataTables(): Promise<DataTables> {
  return (await isTestMode()) ? TEST_TABLES : REAL_TABLES;
}

/** What is in test mode's tables: counts per kind (for the admin page) and in total. */
export async function getTestDataSummary(): Promise<{ label: string; rows: number }[]> {
  const t = TEST_TABLES;
  const n = (table: Parameters<typeof db.$count>[0]) => db.$count(table);
  const [counts, movements, vista, closing, openings, cash, logs, qrOrders, qrPayments] = await Promise.all([
    n(t.stockEntries),
    n(t.stockMovements),
    n(t.vistaUploads),
    n(t.closingSheets),
    n(t.physicalOpenings),
    n(t.cashDeclarations),
    n(t.auditLogs),
    n(t.qrOrders),
    n(t.qrOnlinePayments),
  ]);
  return [
    { label: "Stock counts", rows: counts },
    { label: "Receipt & rejection lines", rows: movements },
    { label: "Vista uploads", rows: vista },
    { label: "Stock closing sheets", rows: closing },
    { label: "Physical openings", rows: openings },
    { label: "Cash & card declarations", rows: cash },
    { label: "Test audit entries", rows: logs },
    ...(qrOrders > 0 ? [{ label: "QR orders", rows: qrOrders }] : []),
    ...(qrPayments > 0 ? [{ label: "QR online payments", rows: qrPayments }] : []),
  ];
}

export async function getTestDataCount(): Promise<number> {
  return (await getTestDataSummary()).reduce((a, b) => a + b.rows, 0);
}
