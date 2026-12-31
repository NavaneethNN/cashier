/**
 * The Evening closing opens only once every section's Morning closing is in.
 *
 * The Morning closing is the Evening shift's starting point (Operation 1 carries it as the
 * Evening opening; in Operation 2 the common products still do), so no Evening count may
 * start while a section is still on its Morning closing. A section counts as done once its
 * Morning closing is submitted by staff (status Closing Completed; a count the admin closed
 * keeps that status);
 * the Stock Closing lock is not needed. The sections that must finish are the active stock
 * sections that have products to count (the Box Office counts no stock and is left out).
 * Once the Evening closing has started (an Evening count or shared Evening counting exists
 * for the day), it stays open: a section activated or given products later that evening,
 * or an early opening taken back, never locks staff out of a count they have begun.
 *
 * The admin or a duty officer can open the Evening closing early for one business date
 * (for a day a section is not counted, e.g. the Lounge); each use is audited.
 *
 * What the lock covers for staff: the Evening closing count, the optional Evening opening
 * count, their edits and shared (live) counting into the Evening closing. Receipt &
 * Rejection, the Morning closing (Evening staff may fill a missing one themselves) and cash
 * stay open. The server checks it on every save (src/lib/data/evening-gate.ts).
 *
 * Pure (client-safe) and unit-tested.
 */

export type GateSection = { id: string; name: string; slug: string };

/** Who opened the Evening closing early for a date, and when (ISO). */
export type EveningOverride = { byName: string; at: string };

export type EveningGate = {
  /** Staff may work on the Evening closing. */
  open: boolean;
  /** Sections whose Morning closing is not submitted yet, in section order. */
  pending: GateSection[];
  /** Set when the admin or a duty officer opened it early for the day. */
  override: EveningOverride | null;
  /** An Evening count (or shared Evening counting) exists for the day: it stays open. */
  started: boolean;
};

/** Morning closing statuses that count as done: submitted by staff (a count the admin closed stays COMPLETED). */
const MORNING_DONE_STATUSES: readonly string[] = ["COMPLETED"];

export const isMorningDone = (status: string | null | undefined) => !!status && MORNING_DONE_STATUSES.includes(status);

/**
 * The gate for a day: open when every required section has its Morning closing in, when it
 * was opened early, or once the Evening closing has started. `morningStatus` is each
 * section's Morning closing status (missing = not started).
 */
export function eveningGate(
  required: readonly GateSection[],
  morningStatus: ReadonlyMap<string, string>,
  override: EveningOverride | null,
  started = false,
): EveningGate {
  const pending = required.filter((s) => !isMorningDone(morningStatus.get(s.id)));
  return { open: pending.length === 0 || override !== null || started, pending, override, started };
}

const listNames = (names: string[]) => (names.length <= 1 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`);

/** What staff are told when the Evening closing is still locked. */
export function eveningLockedMessage(pending: readonly GateSection[]): string {
  const names = pending.map((s) => s.name);
  return names.length
    ? `The evening closing opens once every section's morning closing is submitted. Still waiting for ${listNames(names)}.`
    : "The evening closing opens once every section's morning closing is submitted.";
}

/** Short status for a badge or a line: "Waiting for Lounge and Kitchen". */
export function eveningWaitingText(pending: readonly GateSection[]): string {
  return pending.length ? `Waiting for ${listNames(pending.map((s) => s.name))} morning closing` : "Open";
}

/* Early openings, kept in app_settings as { [businessDate]: { byName, at } }. */

export const EVENING_OVERRIDE_KEY = "evening_closing_opened";
/** Test mode's early openings are kept apart, so trying the switch never opens a real day. */
export const EVENING_OVERRIDE_TEST_KEY = "evening_closing_opened_test";

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** A stored value, keeping only well-formed entries. */
export function readEveningOverrides(value: unknown): Record<string, EveningOverride> {
  const out: Record<string, EveningOverride> = {};
  if (!value || typeof value !== "object" || Array.isArray(value)) return out;
  for (const [date, v] of Object.entries(value as Record<string, unknown>)) {
    if (!DATE.test(date) || !v || typeof v !== "object") continue;
    const { byName, at } = v as Partial<EveningOverride>;
    if (typeof byName === "string" && typeof at === "string") out[date] = { byName, at };
  }
  return out;
}

/** Days of early openings kept (older ones are dropped when the setting is written). */
const OVERRIDE_KEEP_DAYS = 31;

const daysBefore = (date: string, days: number) => {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - days);
  return d.toISOString().slice(0, 10);
};

/** The stored map with `date` opened (or, with null, no longer opened), dropping entries over a month old. */
export function withEveningOverride(
  current: Readonly<Record<string, EveningOverride>>,
  date: string,
  entry: EveningOverride | null,
): Record<string, EveningOverride> {
  const keepFrom = daysBefore(date, OVERRIDE_KEEP_DAYS);
  const next: Record<string, EveningOverride> = {};
  for (const [d, v] of Object.entries(current)) if (d >= keepFrom && d !== date) next[d] = v;
  if (entry) next[date] = entry;
  return next;
}

/**
 * Sections whose Morning closing is late: the Evening closing is still locked for every
 * section and the Morning shift has ended (`due`: the latest end of the active Morning
 * shifts). On 30 Dec 2026 the Lounge's came in at 1:37 AM, so every Evening count waited
 * for it; the dashboard warns the office from the end of the Morning shift so someone can
 * chase it, or open the Evening closing early in Settings.
 */
export function lateMorningClosings(gate: EveningGate, due: Date | null, now: Date = new Date()): GateSection[] {
  return !gate.open && due !== null && now >= due ? gate.pending : [];
}

/** The dashboard line: "Lounge's morning closing isn't in yet, so the evening closing is still locked for every section." */
export function lateMorningText(pending: readonly GateSection[]): string {
  const names = pending.map((s) => s.name);
  const whose = names.length === 1 ? `${names[0]}'s morning closing isn't` : `The morning closings of ${listNames(names)} aren't`;
  return `${whose} in yet, so the evening closing is still locked for every section.`;
}
