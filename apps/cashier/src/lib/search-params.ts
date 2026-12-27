import { addDays, daySpan, getBusinessDate, isIsoDate, MAX_RANGE_DAYS } from "@kg/core/dates";

export type SearchParams = Record<string, string | string[] | undefined>;

export function one(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export function parseDate(value: string | string[] | undefined, fallback = getBusinessDate()): string {
  const v = one(value);
  return isIsoDate(v) ? v : fallback;
}

/**
 * Reads `from`/`to` (YYYY-MM-DD), defaulting to today. Swaps reversed ranges
 * and clamps to MAX_RANGE_DAYS so a single request can't scan unbounded data.
 */
export function parseRange(sp: SearchParams): { from: string; to: string; clamped: boolean } {
  const today = getBusinessDate();
  let from = parseDate(sp.from, today);
  let to = parseDate(sp.to, from);
  if (from > to) [from, to] = [to, from];
  const clamped = daySpan(from, to) > MAX_RANGE_DAYS;
  if (clamped) from = addDays(to, -(MAX_RANGE_DAYS - 1));
  return { from, to, clamped };
}

export function toQuery(params: Record<string, string | number | undefined | null>): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== "") q.set(k, String(v));
  const s = q.toString();
  return s ? `?${s}` : "";
}
