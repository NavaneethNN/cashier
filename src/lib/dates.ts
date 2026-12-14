/**
 * Business-date helpers. All business dates are ISO strings (YYYY-MM-DD) in
 * Asia/Kolkata. The UI shows dates as DD-MM-YYYY.
 *
 * A cinema's last show often ends after midnight, so the business day starts
 * at BUSINESS_DAY_START_HOUR (default 06:00 IST, the same as Vista's reports,
 * which run 6:00 AM till 6:00 AM): a closing count or cash declaration made at
 * 01:30 or 05:30 still belongs to the previous business date.
 */
export const BUSINESS_TIMEZONE = "Asia/Kolkata";

/** Vista's business day starts at 6 AM; keep the app's day the same unless configured. */
export const DEFAULT_BUSINESS_DAY_START_HOUR = 6;
const START_HOUR = Number(process.env.BUSINESS_DAY_START_HOUR || DEFAULT_BUSINESS_DAY_START_HOUR);
export const BUSINESS_DAY_START_HOUR =
  Number.isInteger(START_HOUR) && START_HOUR >= 0 && START_HOUR < 12 ? START_HOUR : DEFAULT_BUSINESS_DAY_START_HOUR;

/** Maximum span (inclusive) for range reports and exports. */
export const MAX_RANGE_DAYS = 93;

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

const isoFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: BUSINESS_TIMEZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

const dateTimeFormatter = new Intl.DateTimeFormat("en-GB", {
  timeZone: BUSINESS_TIMEZONE,
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hour12: true,
});

const timeFormatter = new Intl.DateTimeFormat("en-GB", {
  timeZone: BUSINESS_TIMEZONE,
  hour: "2-digit",
  minute: "2-digit",
  hour12: true,
});

/** Current business date (YYYY-MM-DD) in Asia/Kolkata, honouring the day cut-over hour. */
export function getBusinessDate(now: Date = new Date()): string {
  return isoFormatter.format(new Date(now.getTime() - BUSINESS_DAY_START_HOUR * 3_600_000));
}

export function isIsoDate(value: unknown): value is string {
  if (typeof value !== "string" || !ISO_DATE.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

export function addDays(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Inclusive number of days from `from` to `to` (1 when equal). */
export function daySpan(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1;
}

/** Every ISO date from `from` to `to`, inclusive. */
export function eachDay(from: string, to: string): string[] {
  const days: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) days.push(d);
  return days;
}

/** YYYY-MM-DD → DD-MM-YYYY */
export function formatDate(isoDate: string): string {
  const [y, m, d] = isoDate.split("-");
  return y && m && d ? `${d}-${m}-${y}` : isoDate;
}

/** Timestamp → "DD-MM-YYYY, hh:mm am" in Asia/Kolkata. */
export function formatDateTime(value: Date | string | null | undefined): string {
  if (!value) return "—";
  const date = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) return "—";
  return dateTimeFormatter.format(date).replaceAll("/", "-");
}

/** Timestamp → "hh:mm am" in Asia/Kolkata. */
export function formatTime(value: Date | string | null | undefined): string {
  if (!value) return "—";
  const date = typeof value === "string" ? new Date(value) : value;
  return Number.isNaN(date.getTime()) ? "—" : timeFormatter.format(date);
}

/** Long, friendly form used in headers, e.g. "Sunday, 06-12-2026". */
export function formatDateLong(isoDate: string): string {
  const weekday = new Date(`${isoDate}T00:00:00Z`).toLocaleDateString("en-IN", { weekday: "long", timeZone: "UTC" });
  return `${weekday}, ${formatDate(isoDate)}`;
}
