/**
 * Stock quantities: non-negative, up to 3 decimal places (kg / litres).
 * Arithmetic is done in integer thousandths to avoid floating-point drift.
 */
export const MAX_QUANTITY = 999_999_999;
const MAX_TERMS = 50;
const TERM = /^\d+(\.\d{1,3})?$/;

export type QuantityParse = { ok: true; value: number } | { ok: false; error: string };

/** Normalises typed text: unicode minus/plus signs, spaces. */
export function normalizeExpression(text: string): string {
  return text
    .replace(/[\u2212\u2013\u2014]/g, "-")
    .replace(/\uFF0B/g, "+")
    .replace(/\s+/g, "");
}

/** True when the text is a sum/difference (e.g. "10+2"), not a plain number. */
export function isExpression(raw: string): boolean {
  return /\d[+-]/.test(normalizeExpression(raw));
}

/**
 * Parses a quantity, which may be written as a sum or difference of numbers
 * ("10+2", "10-2", "5+5-1.5") to make counting easier. Evaluated exactly in
 * integer thousandths.
 */
function parse(raw: unknown, allowNegative: boolean): QuantityParse {
  const text = typeof raw === "number" ? String(raw) : typeof raw === "string" ? normalizeExpression(raw) : "";
  if (text === "") return { ok: false, error: "Required" };

  const tokens = text.match(/[+-]|[^+-]+/g) ?? [];
  let total = 0;
  let terms = 0;
  let sign: 1 | -1 | null = 1;
  let leading = true;
  for (const token of tokens) {
    if (token === "+" || token === "-") {
      if (sign !== null && !leading) return { ok: false, error: "Two signs in a row" };
      if (leading && token === "-") sign = -1;
      else if (leading) sign = 1;
      else sign = token === "-" ? -1 : 1;
      leading = false;
      continue;
    }
    if (!TERM.test(token)) return { ok: false, error: "Enter a number (max 3 decimals)" };
    if (sign === null) return { ok: false, error: "Enter a number (max 3 decimals)" };
    const milli = Math.round(Number(token) * 1000);
    if (milli > MAX_QUANTITY * 1000) return { ok: false, error: "Too large" };
    total += sign * milli;
    sign = null;
    leading = false;
    if (++terms > MAX_TERMS) return { ok: false, error: "Too many numbers" };
  }
  if (sign !== null) return { ok: false, error: terms === 0 ? "Enter a number" : "Finish the sum" };
  if (!allowNegative && total < 0) return { ok: false, error: "Cannot be negative" };
  if (Math.abs(total) > MAX_QUANTITY * 1000) return { ok: false, error: "Too large" };
  const value = total / 1000;
  return { ok: true, value: value === 0 ? 0 : value };
}

/** Parses a non-negative quantity (zero allowed). */
export function parseQuantity(raw: unknown): QuantityParse {
  return parse(raw, false);
}

export type OptionalQuantityParse = { ok: true; value: number | null } | { ok: false; error: string };

/**
 * A product's count, which may be left blank: not every section stocks every
 * product, so a blank means "not counted" (null), never zero.
 */
export function parseOptionalQuantity(raw: unknown): OptionalQuantityParse {
  if (raw === undefined || raw === null || (typeof raw === "string" && normalizeExpression(raw) === "")) {
    return { ok: true, value: null };
  }
  return parse(raw, false);
}

/** Parses an adjustment, which may be negative (e.g. wastage). */
export function parseAdjustment(raw: unknown): QuantityParse {
  return parse(raw, true);
}

const toMilli = (n: number) => Math.round(n * 1000);
const fromMilli = (n: number) => n / 1000;

/** Opening + adjustment: what should be on hand before sales. */
export function available(opening: number, adjustment = 0): number {
  return fromMilli(toMilli(opening) + toMilli(adjustment));
}

/** Sale / stock reduction = opening + adjustment − closing. */
export function stockReduction(opening: number, closing: number, adjustment = 0): number {
  return fromMilli(toMilli(opening) + toMilli(adjustment) - toMilli(closing));
}

/** Sale / stock reduction when both counts exist; null when the opening or closing was not counted. */
export function reductionOf(opening: number | null, closing: number | null, adjustment = 0): number | null {
  return opening === null || closing === null ? null : stockReduction(opening, closing, adjustment);
}

/** Most that can be on hand at closing (opening + adjustment); null without an opening count. */
export function maxClosing(opening: number | null, adjustment = 0): number | null {
  return opening === null ? null : available(opening, adjustment);
}

export function sameQuantity(a: number | null, b: number | null): boolean {
  if (a === null || b === null) return a === b;
  return toMilli(a) === toMilli(b);
}

/** DB numeric strings → number (null-safe). */
export function toNumber(value: string | number | null | undefined): number | null {
  if (value === null || value === undefined || value === "") return null;
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : null;
}

/** Numbers → DB numeric strings with 3 decimals. */
export function toDbQuantity(value: number): string {
  return value.toFixed(3);
}

const display = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 3 });

export function formatQuantity(value: number | string | null | undefined): string {
  const n = toNumber(value ?? null);
  return n === null ? "—" : display.format(n);
}
