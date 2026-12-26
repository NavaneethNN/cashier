/**
 * Show times are typed as wall-clock times on a business date ("18:30" on 2026-12-26) and kept as
 * instants. A late show that starts after midnight still belongs to the business date it was typed
 * on (the business day starts at 06:00 IST), so times before the cut-over hour fall on the next
 * calendar day. `zonedTime` is copied from Qros (packages/core/money.ts).
 */
import { BUSINESS_DAY_START_HOUR, BUSINESS_TIMEZONE, addDays } from "../dates.ts";
import { QrInputError } from "./errors.ts";

/** The instant for a wall-clock date and time in a timezone: ("2026-11-23", "18:30"). */
export function zonedTime(day: string, hhmm: string, timeZone = BUSINESS_TIMEZONE): Date {
  const [y, mo, d] = day.split("-").map(Number) as [number, number, number];
  const [h, mi] = hhmm.split(":").map(Number) as [number, number];
  const asUtc = Date.UTC(y, mo - 1, d, h, mi);
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" })
      .formatToParts(new Date(asUtc))
      .map((p) => [p.type, p.value]),
  );
  const zoneClock = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), Number(parts.hour), Number(parts.minute));
  return new Date(asUtc - (zoneClock - asUtc));
}

/** "18:30" for an instant, in IST. */
export function zonedClock(at: Date, timeZone = BUSINESS_TIMEZONE): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(at);
}

const HHMM = /^([01]?\d|2[0-3]):([0-5]\d)$/;

/** "9:05" -> "09:05", or null when it isn't a 24-hour time. */
export function normalizeClock(raw: string): string | null {
  const m = HHMM.exec(raw.trim());
  return m ? `${m[1]!.padStart(2, "0")}:${m[2]}` : null;
}

/** The instant for a time typed on a business date: before the cut-over hour means after midnight. */
export function businessTime(businessDate: string, hhmm: string): Date {
  const hour = Number(hhmm.slice(0, 2));
  return zonedTime(hour < BUSINESS_DAY_START_HOUR ? addDays(businessDate, 1) : businessDate, hhmm);
}

export type ShowInput = { start: string; interval: string; end: string };
export type ShowInstants = { startsAt: Date; intervalAt: Date | null; endsAt: Date };

/**
 * Typed show times -> instants. The interval is optional. The end may roll past midnight
 * (a 22:30 show ending 01:15), but a show can't run longer than 6 hours.
 */
export function parseShowTimes(businessDate: string, input: ShowInput): ShowInstants {
  const start = normalizeClock(input.start);
  const end = normalizeClock(input.end);
  if (!start) throw new QrInputError("Type the start time as 24-hour time, like 18:30.");
  if (!end) throw new QrInputError("Type the end time as 24-hour time, like 21:15.");
  const startsAt = businessTime(businessDate, start);
  let endsAt = businessTime(businessDate, end);
  if (endsAt <= startsAt) endsAt = new Date(endsAt.getTime() + 86_400_000);
  if (endsAt.getTime() - startsAt.getTime() > 6 * 3_600_000) throw new QrInputError("A show can't run longer than 6 hours. Check the times.");
  let intervalAt: Date | null = null;
  if (input.interval.trim()) {
    const interval = normalizeClock(input.interval);
    if (!interval) throw new QrInputError("Type the interval as 24-hour time, like 20:00, or leave it empty.");
    intervalAt = businessTime(businessDate, interval);
    if (intervalAt < startsAt) intervalAt = new Date(intervalAt.getTime() + 86_400_000);
    if (intervalAt <= startsAt || intervalAt >= endsAt) throw new QrInputError("The interval must be between the start and the end.");
  }
  return { startsAt, intervalAt, endsAt };
}
