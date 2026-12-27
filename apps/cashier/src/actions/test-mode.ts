"use server";

import { eq, sql } from "drizzle-orm";
import { refresh } from "next/cache";
import { db } from "@kg/db";
import { getTableConfig } from "drizzle-orm/pg-core";
import { appSettings, TEST_TABLES } from "@kg/db/schema";
import { type ActionResult, runAction } from "@kg/core/action";
import { audit } from "@kg/core/audit";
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
    await db
      .insert(appSettings)
      .values({ key: TEST_MODE_KEY, value, updatedBy: session.userId })
      .onConflictDoUpdate({ target: appSettings.key, set: { value, updatedBy: session.userId, updatedAt: new Date() } });
    await audit({ userId: session.userId, action: enabled ? "TEST_MODE_ON" : "TEST_MODE_OFF", entityType: "settings", entityId: TEST_MODE_KEY });
    refresh();
    return {
      ok: true,
      message: enabled
        ? "Test mode on"
        : "Test mode is off: back to live rules and real data.",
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
    await db.execute(sql`TRUNCATE ${sql.join(tables, sql`, `)}`);
    // Test mode's early evening openings go with the test counts.
    await db.delete(appSettings).where(eq(appSettings.key, EVENING_OVERRIDE_TEST_KEY));
    await audit({ userId: session.userId, action: "TEST_DATA_CLEARED", entityType: "settings", entityId: TEST_MODE_KEY, oldValue: { rows } });
    refresh();
    return { ok: true, message: rows ? `Deleted ${rows} test record(s).` : "There was no test data." };
  });
}
