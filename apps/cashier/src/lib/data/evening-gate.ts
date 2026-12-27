import "server-only";
import { cache } from "react";
import { and, eq } from "drizzle-orm";
import { db } from "@kg/db";
import { appSettings } from "@kg/db/schema";
import { UserError } from "@kg/core/action";
import {
  EVENING_OVERRIDE_KEY,
  EVENING_OVERRIDE_TEST_KEY,
  type EveningGate,
  type EveningOverride,
  eveningGate,
  eveningLockedMessage,
  type GateSection,
  readEveningOverrides,
} from "@/lib/evening-gate";
import { dataTables, isTestMode } from "@kg/core/test-mode";
import { getCountableCounts } from "./products";
import { getStockSections } from "./sections";

/** The app_settings key of the current mode's early openings (test mode keeps its own). */
export async function eveningOverrideKey(): Promise<string> {
  return (await isTestMode()) ? EVENING_OVERRIDE_TEST_KEY : EVENING_OVERRIDE_KEY;
}

/** Every stored early opening of the current mode. */
export async function getEveningOverrides(): Promise<Record<string, EveningOverride>> {
  const key = await eveningOverrideKey();
  const [row] = await db.select({ value: appSettings.value }).from(appSettings).where(eq(appSettings.key, key));
  return readEveningOverrides(row?.value);
}

/** The sections whose Morning closing the Evening waits for: active stock sections with products to count. */
export async function getGateSections(): Promise<GateSection[]> {
  const [sections, counts] = await Promise.all([getStockSections(), getCountableCounts()]);
  return sections.filter((s) => s.isActive && (counts.get(s.id) ?? 0) > 0).map(({ id, name, slug }) => ({ id, name, slug }));
}

/**
 * Whether staff may work on a day's Evening closing (see src/lib/evening-gate.ts). Read fresh
 * on every request (never cached across requests), in the current mode's tables, so a save
 * is always checked against the latest Morning closings.
 */
export const getEveningGate = cache(async (businessDate: string): Promise<EveningGate> => {
  const { stockEntries, countDrafts } = await dataTables();
  const [required, entries, [drafting], overrides] = await Promise.all([
    getGateSections(),
    db
      .select({ sectionId: stockEntries.sectionId, shift: stockEntries.shift, status: stockEntries.status })
      .from(stockEntries)
      .where(eq(stockEntries.businessDate, businessDate)),
    // Shared Evening counting already under way (rows exist only while a stage is being counted).
    db
      .select({ productId: countDrafts.productId })
      .from(countDrafts)
      .where(and(eq(countDrafts.businessDate, businessDate), eq(countDrafts.shift, "EVENING")))
      .limit(1),
    getEveningOverrides(),
  ]);
  const morning = new Map(entries.filter((e) => e.shift === "MORNING").map((e) => [e.sectionId, e.status]));
  const started = entries.some((e) => e.shift === "EVENING") || drafting !== undefined;
  return eveningGate(required, morning, overrides[businessDate] ?? null, started);
});

/** Refuses staff work on the Evening closing while a section's Morning closing is still open. */
export async function assertEveningOpen(businessDate: string, shift: "MORNING" | "EVENING"): Promise<void> {
  if (shift !== "EVENING") return;
  const gate = await getEveningGate(businessDate);
  if (!gate.open) throw new UserError(eveningLockedMessage(gate.pending));
}
