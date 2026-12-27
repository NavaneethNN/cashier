import { addDays, BUSINESS_DAY_START_HOUR } from "@kg/core/dates";

/*
 * Work shifts (client-safe).
 *
 * The admin configures the shifts (Admin → Shifts): a name, hours and what
 * the shift works as. "Works as" is one of three fixed types, and it is what
 * the rest of the app follows:
 *  - stock: a Morning-type shift counts the morning closing, an Evening-type
 *    one the evening closing, a Mid-type one the morning closing only (it
 *    leaves before the evening closing);
 *  - duty allocation: the slots a person can be put in, and the slots a TL
 *    may fill, are set per type.
 * The admin also chooses how long after the shift ends staff on it can still
 * declare cash and enter stock.
 */

/** What a shift works as. */
export const SHIFTS = [
  { id: "MORNING", label: "Morning", short: "M", note: "Counts the morning closing · morning duty slots" },
  { id: "MID", label: "Mid", short: "Mid", note: "Counts the morning closing only · any duty slot (a Mid TL fills every slot)" },
  { id: "EVENING", label: "Evening", short: "E", note: "Counts the evening closing · evening duty slots" },
] as const;

export type Shift = (typeof SHIFTS)[number]["id"];
export const SHIFT_IDS: Shift[] = SHIFTS.map((s) => s.id);
export const isShift = (v: unknown): v is Shift => typeof v === "string" && (SHIFT_IDS as string[]).includes(v);
export const shiftInfo = (id: Shift) => SHIFTS.find((s) => s.id === id)!;

/** A roster entry that is not a shift: the person is off that day (no team, no duties). */
export const WEEK_OFF = "WEEK_OFF" as const;
/** A roster entry: a work shift id, or WEEK_OFF. */
export type RosterEntry = string;

/** Colours a shift can have (whole class names, so Tailwind keeps them). */
export const SHIFT_COLORS = {
  amber: { label: "Amber", dot: "bg-amber-500", soft: "border-amber-300 bg-amber-50 text-amber-800" },
  emerald: { label: "Green", dot: "bg-emerald-500", soft: "border-emerald-300 bg-emerald-50 text-emerald-800" },
  violet: { label: "Violet", dot: "bg-violet-500", soft: "border-violet-300 bg-violet-50 text-violet-800" },
  sky: { label: "Blue", dot: "bg-sky-500", soft: "border-sky-300 bg-sky-50 text-sky-800" },
  rose: { label: "Rose", dot: "bg-rose-500", soft: "border-rose-300 bg-rose-50 text-rose-800" },
  orange: { label: "Orange", dot: "bg-orange-500", soft: "border-orange-300 bg-orange-50 text-orange-800" },
  teal: { label: "Teal", dot: "bg-teal-500", soft: "border-teal-300 bg-teal-50 text-teal-800" },
  slate: { label: "Grey", dot: "bg-slate-500", soft: "border-slate-300 bg-slate-50 text-slate-800" },
} as const;
export type ShiftColor = keyof typeof SHIFT_COLORS;
export const SHIFT_COLOR_IDS = Object.keys(SHIFT_COLORS) as ShiftColor[];
export const isShiftColor = (v: unknown): v is ShiftColor => typeof v === "string" && Object.hasOwn(SHIFT_COLORS, v);
export const colorOf = (c: string) => SHIFT_COLORS[isShiftColor(c) ? c : "sky"];

/** A shift as the admin configured it. */
export type WorkShift = {
  id: string;
  name: string;
  /** Tag on the allocation board, e.g. "M". */
  shortName: string;
  /** Minutes after midnight, IST. An end at or before the start is the next day. */
  startMinute: number;
  endMinute: number;
  worksAs: Shift;
  color: ShiftColor;
  isActive: boolean;
  /** Cash declaration closes this many minutes after the shift ends (null: at the end of the business day). */
  cashCloseMinutes: number | null;
  /** Stock counts, receipts and rejections close this many minutes after the shift ends (null: no limit). */
  stockCloseMinutes: number | null;
};

/** Most minutes a window may stay open after the shift ends. */
export const MAX_CLOSE_MINUTES = 1440;

/** 540 → "9 AM", 570 → "9:30 AM", 0 → "12 AM". */
export function formatClock(minute: number): string {
  const h = Math.floor(minute / 60) % 24;
  const m = minute % 60;
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}${m ? `:${String(m).padStart(2, "0")}` : ""} ${h < 12 ? "AM" : "PM"}`;
}

/** "9 AM – 6 PM" */
export const shiftHours = (s: Pick<WorkShift, "startMinute" | "endMinute">) => `${formatClock(s.startMinute)} – ${formatClock(s.endMinute)}`;

/** 90 → "1 h 30 min", 120 → "2 h", 30 → "30 min". */
export function formatDuration(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return [h ? `${h} h` : "", m ? `${m} min` : ""].filter(Boolean).join(" ") || "0 min";
}

/** "2 h after the shift ends", "when the shift ends", or the no-limit text. */
export function closeRule(minutes: number | null, none: string): string {
  if (minutes === null) return none;
  return minutes === 0 ? "when the shift ends" : `${formatDuration(minutes)} after the shift ends`;
}

/** "HH:MM" (an <input type="time"> value) → minutes after midnight. */
export function parseClock(value: unknown): number | null {
  if (typeof value !== "string") return null;
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value.trim());
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
}
/** Minutes after midnight → "HH:MM". */
export const clockValue = (minute: number) => `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;

/** Length of a shift in minutes (an end at or before the start is the next day). */
export const shiftLength = (s: Pick<WorkShift, "startMinute" | "endMinute">) => (s.endMinute - s.startMinute + 1440) % 1440 || 1440;

/** India has no daylight saving: IST is always UTC+5:30. */
const IST_OFFSET_MS = 330 * 60_000;
const CUT_OVER = BUSINESS_DAY_START_HOUR * 60;
/** Minutes from the business day's start at midnight: the early hours (before the cut-over) come last. */
const dayMinute = (m: number) => (m < CUT_OVER ? m + 1440 : m);

/**
 * When a shift starts and ends on a business date. A start before the day's
 * cut-over (6 AM) is in the early hours after that calendar date.
 */
export function shiftTimes(s: Pick<WorkShift, "startMinute" | "endMinute">, businessDate: string): { start: Date; end: Date } {
  const start = Date.parse(`${businessDate}T00:00:00Z`) - IST_OFFSET_MS + dayMinute(s.startMinute) * 60_000;
  return { start: new Date(start), end: new Date(start + shiftLength(s) * 60_000) };
}

/** When a business day ends: the next day's cut-over. */
export function businessDayEnd(businessDate: string): Date {
  return new Date(Date.parse(`${addDays(businessDate, 1)}T00:00:00Z`) - IST_OFFSET_MS + CUT_OVER * 60_000);
}

/**
 * When cash declaration or stock entry closes for someone on this shift.
 * Without a limit, cash stays open until the business day ends and stock has
 * no limit (null).
 */
export function closesAt(s: WorkShift, businessDate: string, what: "cash" | "stock"): Date | null {
  const minutes = what === "cash" ? s.cashCloseMinutes : s.stockCloseMinutes;
  if (minutes === null) return what === "cash" ? businessDayEnd(businessDate) : null;
  return new Date(shiftTimes(s, businessDate).end.getTime() + minutes * 60_000);
}

/**
 * When stock entry for a Morning or Evening closing ends: the latest stock close time of the
 * active shifts that count it (worksAs). Null when none of them has a stock window.
 */
export function countShiftClosesAt(shifts: WorkShift[], countShift: "MORNING" | "EVENING", businessDate: string): Date | null {
  let latest: Date | null = null;
  for (const s of shifts) {
    if (!s.isActive || s.worksAs !== countShift) continue;
    const at = closesAt(s, businessDate, "stock");
    if (at === null) return null;
    if (!latest || at > latest) latest = at;
  }
  return latest;
}

/** Shifts in the order of the day: by start time from the cut-over, then name. */
export function sortShifts<T extends Pick<WorkShift, "startMinute" | "name">>(list: T[]): T[] {
  return [...list].sort((a, b) => dayMinute(a.startMinute) - dayMinute(b.startMinute) || a.name.localeCompare(b.name));
}

/** Time until `to`, e.g. "1 h 20 min". */
export function timeLeft(to: Date, now: Date = new Date()): string {
  return formatDuration(Math.max(0, Math.ceil((to.getTime() - now.getTime()) / 60_000)));
}
