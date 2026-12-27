"use server";

import { eq, sql } from "drizzle-orm";
import { refresh } from "next/cache";
import { atomic, db } from "@kg/db";
import { appSettings } from "@kg/db/schema";
import { type ActionResult, runAction, UserError } from "@kg/core/action";
import { auditInto, auditTable } from "@kg/core/audit";
import { assertPermission } from "@/lib/auth/dal";
import { getBusinessDate } from "@kg/core/dates";
import { eveningOverrideKey, getEveningGate, getEveningOverrides } from "@/lib/data/evening-gate";
import { withEveningOverride } from "@/lib/evening-gate";

/** Guards against a page left open over the 6 AM cut-over acting on the new day. */
function today(date: unknown): string {
  const businessDate = getBusinessDate();
  if (date !== businessDate) throw new UserError("The business date has changed since this page was opened. Please reload the page.");
  return businessDate;
}

/**
 * Opens today's Evening closing for staff before every section's Morning closing is in
 * (for a day a section is not counted). The admin or a duty officer; audited. Test mode
 * keeps its own setting, so trying it never opens a real day.
 */
export async function openEveningEarly(input: { businessDate: string }): Promise<ActionResult> {
  return runAction(async () => {
    const session = await assertPermission("settings");
    const businessDate = today(input?.businessDate);
    const gate = await getEveningGate(businessDate);
    if (gate.override) return { ok: true, message: `Already opened by ${gate.override.byName}` };
    if (gate.open) return { ok: true, message: "Every morning closing is in: the evening closing is already open" };
    const key = await eveningOverrideKey();
    const current = await getEveningOverrides();
    const value = withEveningOverride(current, businessDate, { byName: session.fullName, at: new Date().toISOString() });
    const entry = JSON.stringify({ [businessDate]: value[businessDate] });
    // Entries over a month old are dropped as the setting is written.
    const old = Object.keys(current).filter((d) => !(d in value));
    await atomic([
      // Merged in the database, so an opening saved meanwhile for another day is kept.
      db
        .insert(appSettings)
        .values({ key, value, updatedBy: session.userId })
        .onConflictDoUpdate({
          target: appSettings.key,
          set: { value: sql`(${appSettings.value} - ${`{${old.join(",")}}`}::text[]) || ${entry}::jsonb`, updatedBy: session.userId, updatedAt: new Date() },
        }),
      auditInto(await auditTable(), {
        userId: session.userId,
        action: "EVENING_OPENED_EARLY",
        entityType: "settings",
        entityId: key,
        newValue: { businessDate, pending: gate.pending.map((s) => s.name) },
      }),
    ]);
    refresh();
    return { ok: true, message: "Evening closing opened for today" };
  });
}

/**
 * Takes back an early opening by mistake: staff wait for the Morning closings again. Refused
 * once an Evening count has been started, so nobody is left with an Evening count they can
 * no longer finish or edit.
 */
export async function undoEveningEarly(input: { businessDate: string }): Promise<ActionResult> {
  return runAction(async () => {
    const session = await assertPermission("settings");
    const businessDate = today(input?.businessDate);
    const gate = await getEveningGate(businessDate);
    if (!gate.override) return { ok: true, message: "The evening closing was not opened early today" };
    // Once an Evening count has started the gate stays open anyway (src/lib/evening-gate.ts), so a
    // count begun just as this runs is never locked out; refusing here keeps the screen honest.
    if (gate.started) throw new UserError("Staff have already started the evening closing, so it stays open.");
    const key = await eveningOverrideKey();
    await atomic([
      db
        .update(appSettings)
        .set({ value: sql`${appSettings.value} - ${businessDate}::text`, updatedBy: session.userId, updatedAt: new Date() })
        .where(eq(appSettings.key, key)),
      auditInto(await auditTable(), {
        userId: session.userId,
        action: "EVENING_OPEN_UNDONE",
        entityType: "settings",
        entityId: key,
        oldValue: { businessDate, byName: gate.override.byName, at: gate.override.at },
      }),
    ]);
    refresh();
    return { ok: true, message: "Evening closing waits for the morning closings again" };
  });
}
