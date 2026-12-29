/**
 * Interval Mode and timer mode of a section's Orders screen. Pure (no database), so the screens, the
 * server and the tests share one set of rules.
 *
 * - **Interval Mode**: one group. It starts when staff turn it on and ends when they turn it off, or
 *   by itself `INTERVAL_MINUTES` later.
 * - **Timer mode**: a group every `minutes` (`TIMER_CHOICES`), until staff turn it off or the
 *   business day ends at 6 AM.
 *
 * A run is stored with when it ends (`endsAt`) and, if turned off early, `stoppedAt`. Whether it is
 * still on is worked out from those times, so it ends on time even if no screen is open.
 *
 * An order belongs to the group whose time span holds the moment it arrived (`createdAt`), for the
 * section the run is for: from `from` up to, not including, `to`. An order that arrives at the
 * moment a group closes goes to the next one, or, after the last one, follows the normal flow.
 */

export const BATCH_MODES = ["interval", "timer"] as const;
export type BatchMode = (typeof BATCH_MODES)[number];
export const isBatchMode = (v: unknown): v is BatchMode => typeof v === "string" && (BATCH_MODES as readonly string[]).includes(v);

/** Interval Mode turns itself off this long after it starts. */
export const INTERVAL_MINUTES = 20;
/** The group lengths staff pick from for timer mode; `DEFAULT_TIMER_MINUTES` is picked to start with. */
export const TIMER_CHOICES = [3, 5, 10, 15] as const;
export const DEFAULT_TIMER_MINUTES = 5;

export type BatchRun = {
  id: string;
  sectionId: string;
  mode: BatchMode;
  /** Interval Mode: how long it lasts. Timer mode: how long each group is. */
  minutes: number;
  startedAt: Date;
  /** When it ends by itself. */
  endsAt: Date;
  /** Turned off before `endsAt`. */
  stoppedAt: Date | null;
};

/** One group of a run: its orders arrived from `from` up to `to`. `no` counts the run's groups from 0. */
export type BatchWindow = {
  runId: string;
  sectionId: string;
  mode: BatchMode;
  no: number;
  from: Date;
  to: Date;
  /** `to` has passed: no more orders join it, and its KOTs can print. */
  closed: boolean;
};

const MINUTE = 60_000;
const ms = (d: Date) => d.getTime();

/** When the run stops taking orders: when it was turned off, or when it ends by itself, whichever is first. */
export const runEnd = (r: Pick<BatchRun, "endsAt" | "stoppedAt">): Date => (r.stoppedAt && ms(r.stoppedAt) < ms(r.endsAt) ? r.stoppedAt : r.endsAt);

/** The run is on at `now`. */
export const isRunning = (r: BatchRun, now: Date): boolean => ms(r.startedAt) <= ms(now) && ms(now) < ms(runEnd(r));

const groupLength = (r: BatchRun) => (r.mode === "interval" ? Number.POSITIVE_INFINITY : Math.max(1, r.minutes) * MINUTE);

/** Group `no` of a run, or null if the run never got that far. */
export function windowByNo(r: BatchRun, no: number, now: Date): BatchWindow | null {
  if (!Number.isInteger(no) || no < 0) return null;
  const start = ms(r.startedAt);
  const end = ms(runEnd(r));
  const length = groupLength(r);
  if (r.mode === "interval" && no > 0) return null;
  const from = r.mode === "interval" ? start : start + no * length;
  if (from >= end) return null;
  const to = Math.min(from + length, end);
  return { runId: r.id, sectionId: r.sectionId, mode: r.mode, no, from: new Date(from), to: new Date(to), closed: ms(now) >= to };
}

/** The group of this run that an order arriving at `at` belongs to, or null if the run wasn't on then. */
export function windowAt(r: BatchRun, at: Date, now: Date): BatchWindow | null {
  const t = ms(at);
  if (t < ms(r.startedAt) || t >= ms(runEnd(r))) return null;
  const no = r.mode === "interval" ? 0 : Math.floor((t - ms(r.startedAt)) / groupLength(r));
  return windowByNo(r, no, now);
}

/** The section's group for an order that arrived at `at`, or null: it follows the normal flow. */
export function batchOf(runs: readonly BatchRun[], sectionId: string, at: Date, now: Date): BatchWindow | null {
  for (const r of runs) {
    if (r.sectionId !== sectionId) continue;
    const w = windowAt(r, at, now);
    if (w) return w;
  }
  return null;
}

/** The section's run that is on now, if any (the newest, should two ever overlap). */
export function runningRun(runs: readonly BatchRun[], sectionId: string, now: Date): BatchRun | null {
  return [...runs].filter((r) => r.sectionId === sectionId && isRunning(r, now)).sort((a, b) => ms(b.startedAt) - ms(a.startedAt))[0] ?? null;
}

/** The group collecting orders now. */
export const currentWindow = (r: BatchRun, now: Date): BatchWindow | null => (isRunning(r, now) ? windowAt(r, now, now) : null);

/** The next moment a running group closes, so a screen can show it without waiting for a change. */
export function nextBoundary(runs: readonly BatchRun[], now: Date): Date | null {
  const times = runs.flatMap((r) => {
    const w = currentWindow(r, now);
    return w ? [ms(w.to)] : [];
  });
  return times.length ? new Date(Math.min(...times)) : null;
}

/** A group's key: the same on every screen and after a reload. */
export const windowKey = (w: Pick<BatchWindow, "runId" | "no">) => `${w.runId}:${w.no}`;

/** How many groups of these runs have closed by `now`: a change in it is a change on the screens. */
export function closedCount(runs: readonly BatchRun[], now: Date): number {
  let n = 0;
  for (const r of runs) {
    const start = ms(r.startedAt);
    const end = ms(runEnd(r));
    if (end <= start || ms(now) <= start) continue;
    const length = groupLength(r);
    if (ms(now) >= end) n += r.mode === "interval" ? 1 : Math.ceil((end - start) / length);
    else if (r.mode === "timer") n += Math.floor((ms(now) - start) / length);
  }
  return n;
}

/**
 * When a run started now ends by itself: Interval Mode after `INTERVAL_MINUTES`; timer mode at the
 * start of the next business day (`dayStartsAt`, the next 6 AM).
 */
export function plannedEnd(mode: BatchMode, now: Date, nextDayStart: Date): Date {
  return mode === "interval" ? new Date(ms(now) + INTERVAL_MINUTES * MINUTE) : nextDayStart;
}

/** The next start of a business day after `now`: `hour` o'clock in India (UTC+5:30, no daylight saving). */
export function nextDayStart(now: Date, hour: number): Date {
  const IST = 330 * MINUTE;
  const local = new Date(ms(now) + IST);
  const at = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate(), hour) - IST;
  return new Date(at > ms(now) ? at : at + 24 * 60 * MINUTE);
}

/** A group as a screen shows it: still collecting, waiting to be printed and accepted, or accepted. */
export type BatchState = "collecting" | "ready" | "accepted";

/**
 * Splits a section's cards into its groups and the rest (the normal flow). `arrived` gives a card's
 * arrival time and `isNew` whether it still waits to be accepted. Groups come oldest first, each
 * with its cards in the order they arrived; groups with no cards are left out.
 */
export function groupBySection<C>(
  cards: readonly C[],
  runs: readonly BatchRun[],
  sectionId: string,
  now: Date,
  arrived: (c: C) => Date,
  isNew: (c: C) => boolean,
): { batches: { window: BatchWindow; state: BatchState; cards: C[] }[]; rest: C[] } {
  const groups = new Map<string, { window: BatchWindow; cards: C[] }>();
  const rest: C[] = [];
  for (const c of cards) {
    const w = batchOf(runs, sectionId, arrived(c), now);
    if (!w) {
      rest.push(c);
      continue;
    }
    const key = windowKey(w);
    const g = groups.get(key) ?? { window: w, cards: [] };
    g.cards.push(c);
    groups.set(key, g);
  }
  const batches = [...groups.values()]
    .map((g) => {
      const cardsInOrder = [...g.cards].sort((a, b) => ms(arrived(a)) - ms(arrived(b)));
      const state: BatchState = !g.window.closed ? "collecting" : cardsInOrder.some(isNew) ? "ready" : "accepted";
      return { window: g.window, state, cards: cardsInOrder };
    })
    .sort((a, b) => ms(a.window.from) - ms(b.window.from) || a.window.runId.localeCompare(b.window.runId));
  return { batches, rest };
}

/** Stored values as a run (null if they don't make one). */
export function cleanRun(row: {
  id: string;
  sectionId: string;
  mode: string;
  minutes: number;
  startedAt: Date;
  endsAt: Date;
  stoppedAt: Date | null;
}): BatchRun | null {
  if (!isBatchMode(row.mode) || !Number.isInteger(row.minutes) || row.minutes < 1) return null;
  return { id: row.id, sectionId: row.sectionId, mode: row.mode, minutes: row.minutes, startedAt: row.startedAt, endsAt: row.endsAt, stoppedAt: row.stoppedAt };
}
