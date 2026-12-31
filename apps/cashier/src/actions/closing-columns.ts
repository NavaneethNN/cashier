"use server";

import { sql } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";
import { atomic, db } from "@kg/db";
import { appSettings } from "@kg/db/schema";
import { type ActionResult, runAction, UserError } from "@kg/core/action";
import { auditStatement } from "@kg/core/audit";
import { assertPermission } from "@/lib/auth/dal";
import { CLOSING_COLUMNS_KEY, OPTIONAL_COLUMN_INFO, OPTIONAL_COLUMNS } from "@/lib/closing-columns";
import { getClosingColumns } from "@/lib/data/closing-columns";

const schema = z.object({ column: z.enum(OPTIONAL_COLUMNS), shown: z.boolean() });

/**
 * Shows or hides one optional column of the Stock Closing table for everyone (Admin →
 * Settings → Stock). Only the screen changes: figures, checks and the download stay as
 * they are. Logged in the real audit log (it is not test data).
 */
export async function setClosingColumn(input: { column: string; shown: boolean }): Promise<ActionResult> {
  return runAction(async () => {
    const session = await assertPermission("settings");
    const r = schema.safeParse(input);
    if (!r.success) throw new UserError("Invalid request. Please reload the page.");
    const { column, shown } = r.data;
    if ((await getClosingColumns()).shown.includes(column) === shown) return { ok: true };
    const since = new Date().toISOString();
    const stamp = JSON.stringify({ since, byName: session.fullName });
    const value = { shown: shown ? [column] : [], since, byName: session.fullName };
    // Merged in the database, so another column turned on or off meanwhile is kept.
    const current = sql`COALESCE(${appSettings.value} -> 'shown', '[]'::jsonb)`;
    const list = shown
      ? sql`(SELECT COALESCE(jsonb_agg(DISTINCT e), '[]'::jsonb) FROM jsonb_array_elements_text(${current} || to_jsonb(${column}::text)) AS e)`
      : sql`(${current} - ${column}::text)`;
    await atomic([
      db
        .insert(appSettings)
        .values({ key: CLOSING_COLUMNS_KEY, value, updatedBy: session.userId })
        .onConflictDoUpdate({
          target: appSettings.key,
          set: { value: sql`jsonb_build_object('shown', ${list}) || ${stamp}::jsonb`, updatedBy: session.userId, updatedAt: new Date() },
        }),
      auditStatement({
        userId: session.userId,
        action: "CLOSING_COLUMNS_SETTING",
        entityType: "settings",
        entityId: CLOSING_COLUMNS_KEY,
        newValue: { column: OPTIONAL_COLUMN_INFO[column].label, shown },
      }),
    ]);
    refresh();
    return { ok: true, message: `${OPTIONAL_COLUMN_INFO[column].label}: ${shown ? "shown" : "hidden"} on the closing sheets` };
  });
}
