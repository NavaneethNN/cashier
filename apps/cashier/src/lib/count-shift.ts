import { BUSINESS_DAY_START_HOUR, BUSINESS_TIMEZONE } from "@kg/core/dates";

/**
 * Stock is closed twice a day, once per shift:
 *  - Morning shift closing (done around 6 PM): the morning staff's stock;
 *  - Evening shift closing (done at night): the stock left at the end of the day.
 * The evening shift carries on with the stock the morning shift left.
 */
export type CountShift = "MORNING" | "EVENING";
export const COUNT_SHIFTS: CountShift[] = ["MORNING", "EVENING"];

export const SHIFT_LABEL: Record<CountShift, string> = {
  MORNING: "Morning shift",
  EVENING: "Evening shift",
};

export const isCountShift = (v: unknown): v is CountShift => v === "MORNING" || v === "EVENING";

/** From a URL value: "morning" | "evening". */
export const parseShiftParam = (v: unknown): CountShift | null =>
  v === "morning" ? "MORNING" : v === "evening" ? "EVENING" : null;
export const shiftParam = (s: CountShift) => (s === "MORNING" ? "morning" : "evening");

/** The hour (Asia/Kolkata) from which a count without a roster shift is the evening closing. */
export const EVENING_FROM_HOUR = 18;

const hourFormatter = new Intl.DateTimeFormat("en-GB", {
  timeZone: BUSINESS_TIMEZONE,
  hour: "2-digit",
  hourCycle: "h23",
});

/**
 * The closings a person may fill. A Morning or Mid-type shift fills the morning
 * closing only (the evening closing is the Evening shift's, and a Mid shift
 * leaves before it); an Evening shift, or someone not on the roster, may fill either.
 */
export function allowedCountShifts(worksAs: string | null | undefined): CountShift[] {
  return worksAs === "MORNING" || worksAs === "MID" ? ["MORNING"] : COUNT_SHIFTS;
}

/** Why a closing is refused to a person's shift, or null when they may fill it. */
export function countShiftRefusal(worksAs: string | null | undefined, countShift: CountShift): string | null {
  if (allowedCountShifts(worksAs).includes(countShift)) return null;
  const who = worksAs === "MID" ? "Mid" : "Morning";
  return `${who} shift fills the morning closing only. The evening closing is for the Evening shift.`;
}

/**
 * The closing a person's count belongs to: their roster shift's (Morning or
 * Evening; a Mid shift counts the morning closing, as it leaves before the
 * evening one); not on the roster, by the time of day: before 6 PM the morning
 * closing, from 6 PM through the night (until the business day's cut-over) the
 * evening closing.
 */
export function defaultCountShift(worksAs: string | null | undefined, now: Date = new Date()): CountShift {
  if (worksAs === "MORNING" || worksAs === "EVENING") return worksAs;
  if (worksAs === "MID") return "MORNING";
  const hour = Number(hourFormatter.format(now));
  // The business day runs past midnight: the hours before the cut-over (6 AM) belong to
  // the evening shift; from the cut-over a new business day starts with its morning.
  return hour >= EVENING_FROM_HOUR || hour < BUSINESS_DAY_START_HOUR ? "EVENING" : "MORNING";
}
