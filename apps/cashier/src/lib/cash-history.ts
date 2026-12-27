import { type CashStatus, reconcile } from "@kg/core/cash";
import { addDays, daySpan, formatDate, isIsoDate, MAX_RANGE_DAYS } from "@kg/core/dates";

/**
 * Cash closing history: one person's (or everyone's) closed cash over a range of
 * business days, with the shortage and excess they add up to. Pure, so the same
 * sums are used by the staff page, the admin page and the Excel export.
 *
 * Only locked days count: until a record is locked its Vista figures can still
 * change (and staff never see them before), so a result is final once locked.
 */

/** One person's cash for one business day. `status` null: in Vista (figures entered) but never declared. */
export type HistoryDay = {
  userId: string;
  businessDate: string;
  status: CashStatus | null;
  /** Declared cash (notes + coins + change cash handed over) and card, paise. */
  cash: number;
  card: number;
  vistaCash: number | null;
  vistaCard: number | null;
};

export type DayResult = { cashDiff: number; cardDiff: number; overall: number };

/** The final result of a locked day; null for anything not locked yet. */
export function lockedResult(day: HistoryDay): DayResult | null {
  if (day.status !== "LOCKED" || day.vistaCash === null || day.vistaCard === null) return null;
  const r = reconcile({ cash: day.cash, card: day.card }, { cash: day.vistaCash, card: day.vistaCard });
  return { cashDiff: r.cashDiff, cardDiff: r.cardDiff, overall: r.overall };
}

/** The result so far (for the admin): declared and both Vista figures entered, locked or not. */
export function currentResult(day: HistoryDay): DayResult | null {
  if (day.status === null || day.vistaCash === null || day.vistaCard === null) return null;
  const r = reconcile({ cash: day.cash, card: day.card }, { cash: day.vistaCash, card: day.vistaCard });
  return { cashDiff: r.cashDiff, cardDiff: r.cardDiff, overall: r.overall };
}

export type HistorySummary = {
  /** Days with a declaration. */
  declared: number;
  /** Locked days: the ones counted below. */
  locked: number;
  /** Declared, not locked yet (not counted). */
  waiting: number;
  /** In Vista with figures but never declared (admin only). */
  notDeclared: number;
  shortDays: number;
  excessDays: number;
  balancedDays: number;
  /** Sum of the shortages of short days, as a positive amount (paise). */
  shortage: number;
  /** Sum of the excesses of excess days (paise). */
  excess: number;
  /** Overall net over the locked days: below zero a shortage, above an excess. */
  net: number;
  cashNet: number;
  cardNet: number;
  /** Declared totals over all declared days. */
  declaredCash: number;
  declaredCard: number;
};

/**
 * Adds up days. A day is short or in excess by its overall result (cash and card
 * together), the same as the "Overall" the admin and staff see for a day.
 */
export function summarizeHistory(days: readonly HistoryDay[]): HistorySummary {
  const s: HistorySummary = {
    declared: 0,
    locked: 0,
    waiting: 0,
    notDeclared: 0,
    shortDays: 0,
    excessDays: 0,
    balancedDays: 0,
    shortage: 0,
    excess: 0,
    net: 0,
    cashNet: 0,
    cardNet: 0,
    declaredCash: 0,
    declaredCard: 0,
  };
  for (const d of days) {
    if (d.status === null) {
      s.notDeclared++;
      continue;
    }
    s.declared++;
    s.declaredCash += d.cash;
    s.declaredCard += d.card;
    const r = lockedResult(d);
    if (!r) {
      s.waiting++;
      continue;
    }
    s.locked++;
    s.net += r.overall;
    s.cashNet += r.cashDiff;
    s.cardNet += r.cardDiff;
    if (r.overall < 0) {
      s.shortDays++;
      s.shortage += -r.overall;
    } else if (r.overall > 0) {
      s.excessDays++;
      s.excess += r.overall;
    } else s.balancedDays++;
  }
  return s;
}

/** Per person, in the order given (e.g. by name). */
export function summarizeByPerson(days: readonly HistoryDay[]): Map<string, HistorySummary> {
  const byUser = new Map<string, HistoryDay[]>();
  for (const d of days) byUser.set(d.userId, [...(byUser.get(d.userId) ?? []), d]);
  return new Map([...byUser].map(([id, list]) => [id, summarizeHistory(list)]));
}

/* ------------------------------------------------------------------ */
/* Ranges                                                              */
/* ------------------------------------------------------------------ */

export const HISTORY_PRESETS = ["today", "yesterday", "month", "last-month", "day", "custom"] as const;
export type HistoryPreset = (typeof HISTORY_PRESETS)[number];

export type HistoryRange = { preset: HistoryPreset; from: string; to: string; label: string; clamped: boolean };

/** First day of the date's month. */
export const monthStart = (iso: string) => `${iso.slice(0, 7)}-01`;

/** Last day of the date's month. */
export function monthEnd(iso: string): string {
  const [y, m] = iso.split("-").map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${iso.slice(0, 7)}-${String(last).padStart(2, "0")}`;
}

const MONTH = new Intl.DateTimeFormat("en-IN", { month: "long", year: "numeric", timeZone: "UTC" });
/** "December 2026" for any date in that month. */
export const monthName = (iso: string) => MONTH.format(new Date(`${monthStart(iso)}T00:00:00Z`));

type Params = Record<string, string | string[] | undefined>;
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
const date = (v: string | string[] | undefined) => {
  const s = first(v);
  return isIsoDate(s) ? s : undefined;
};

/**
 * The range a history page shows, from its URL: `range` = today | yesterday |
 * month (default, this month so far) | last-month | day (`date`) | custom
 * (`from`, `to`). Nothing runs past today; a custom range is put in order and
 * kept to MAX_RANGE_DAYS (the last days of it).
 */
export function historyRange(params: Params, today: string): HistoryRange {
  const raw = first(params.range);
  const preset: HistoryPreset = (HISTORY_PRESETS as readonly string[]).includes(raw ?? "") ? (raw as HistoryPreset) : "month";
  const cap = (d: string) => (d > today ? today : d);
  switch (preset) {
    case "today":
      return { preset, from: today, to: today, label: `Today, ${formatDate(today)}`, clamped: false };
    case "yesterday": {
      const y = addDays(today, -1);
      return { preset, from: y, to: y, label: `Yesterday, ${formatDate(y)}`, clamped: false };
    }
    case "last-month": {
      const end = addDays(monthStart(today), -1);
      return { preset, from: monthStart(end), to: end, label: monthName(end), clamped: false };
    }
    case "day": {
      const d = cap(date(params.date) ?? today);
      return { preset, from: d, to: d, label: formatDate(d), clamped: false };
    }
    case "custom": {
      let from = cap(date(params.from) ?? monthStart(today));
      let to = cap(date(params.to) ?? today);
      if (from > to) [from, to] = [to, from];
      const clamped = daySpan(from, to) > MAX_RANGE_DAYS;
      if (clamped) from = addDays(to, -(MAX_RANGE_DAYS - 1));
      return { preset, from, to, label: from === to ? formatDate(from) : `${formatDate(from)} to ${formatDate(to)}`, clamped };
    }
    default:
      return { preset: "month", from: monthStart(today), to: today, label: `${monthName(today)} so far`, clamped: false };
  }
}

/** The query that reopens a range (for links and the Excel export). */
export function rangeQuery(r: HistoryRange): Record<string, string | undefined> {
  if (r.preset === "day") return { range: "day", date: r.from };
  if (r.preset === "custom") return { range: "custom", from: r.from, to: r.to };
  return { range: r.preset === "month" ? undefined : r.preset };
}
