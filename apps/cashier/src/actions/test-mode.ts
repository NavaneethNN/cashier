"use server";

import { and, eq, exists, isNotNull, isNull, like, notExists, or, sql } from "drizzle-orm";
import { refresh } from "next/cache";
import { atomic, db, withTransaction } from "@kg/db";
import { getTableConfig } from "drizzle-orm/pg-core";
import { appSettings, TEST_TABLES } from "@kg/db/schema";
import { type ActionResult, runAction, UserError } from "@kg/core/action";
import { audit, auditStatement } from "@kg/core/audit";
import { assertPermission } from "@/lib/auth/dal";
import { getTestDataCount, getTestMode, TEST_MODE_KEY } from "@kg/core/test-mode";
import { EVENING_OVERRIDE_TEST_KEY } from "@/lib/evening-gate";

/** Turns test mode on or off (see packages/core/src/test-mode.ts). Logged in the real audit log. */
export async function setTestMode(input: { enabled: boolean }): Promise<ActionResult> {
  return runAction(async () => {
    const session = await assertPermission("test_mode");
    const enabled = input?.enabled === true;
    const current = await getTestMode();
    if (current.enabled === enabled) return { ok: true, message: enabled ? "Test mode is already on." : "Test mode is already off." };
    const value = { enabled, since: new Date().toISOString(), byName: session.fullName };
    await atomic([
      db
        .insert(appSettings)
        .values({ key: TEST_MODE_KEY, value, updatedBy: session.userId })
        .onConflictDoUpdate({ target: appSettings.key, set: { value, updatedBy: session.userId, updatedAt: new Date() } }),
      auditStatement({ userId: session.userId, action: enabled ? "TEST_MODE_ON" : "TEST_MODE_OFF", entityType: "settings", entityId: TEST_MODE_KEY }),
    ]);
    refresh();
    return {
      ok: true,
      message: enabled ? "Test mode on" : "Test mode is off: back to live rules and real data.",
    };
  });
}

/** Deletes everything entered in test mode. Real data is in other tables and is never touched. */
export async function clearTestData(): Promise<ActionResult> {
  return runAction(async () => {
    const session = await assertPermission("test_mode");
    const rows = await getTestDataCount();
    const tables = Object.values(TEST_TABLES);
    // Never let this reach a real table.
    if (tables.some((table) => getTableConfig(table).schema !== "test")) throw new Error("Refusing to clear: a table is not in the test schema.");
    // Test orders can be paid with live keys. Money that still has to go back to a guest must not be forgotten.
    const { qrOnlinePayments: p, qrRefunds: r } = TEST_TABLES;
    const [owed] = await db
      .select({ id: p.id })
      .from(p)
      .where(
        and(
          like(p.keyId, "rzp_live_%"),
          or(
            exists(
              db
                .select({ one: sql`1` })
                .from(r)
                .where(and(eq(r.onlinePaymentId, p.id), isNull(r.givenAt))),
            ),
            and(
              isNotNull(p.paidAt),
              isNull(p.orderId),
              notExists(
                db
                  .select({ one: sql`1` })
                  .from(r)
                  .where(eq(r.onlinePaymentId, p.id)),
              ),
            ),
          ),
        ),
      )
      .limit(1);
    if (owed)
      throw new UserError(
        "A test order was paid with real money and the guest still has to get it back. Record the cash in QR Ordering → Orders first (with test mode on).",
      );
    await withTransaction(async (tx) => {
      await tx.execute(sql`TRUNCATE ${sql.join(tables, sql`, `)}`);
      // Test mode's early evening openings go with the test counts.
      await tx.delete(appSettings).where(eq(appSettings.key, EVENING_OVERRIDE_TEST_KEY));
      await audit({ userId: session.userId, action: "TEST_DATA_CLEARED", entityType: "settings", entityId: TEST_MODE_KEY, oldValue: { rows } }, tx);
    });
    refresh();
    return { ok: true, message: rows ? `Deleted ${rows} test record(s).` : "There was no test data." };
  });
}
