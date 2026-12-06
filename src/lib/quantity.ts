/**
 * Stock quantities: non-negative, up to 3 decimal places (kg / litres).
 * Arithmetic is done in integer thousandths to avoid floating-point drift.
 */
export const MAX_QUANTITY = 999_999_999;
const QUANTITY_PATTERN = /^\d+(\.\d{1,3})?$/;
const SIGNED_PATTERN = /^-?\d+(\.\d{1,3})?$/;

export type QuantityParse = { ok: true; value: number } | { ok: false; error: string };

function parse(raw: unknown, allowNegative: boolean): QuantityParse {
  const text = typeof raw === "number" ? String(raw) : typeof raw === "string" ? raw.trim() : "";
  if (text === "") return { ok: false, error: "Required" };
  if (!(allowNegative ? SIGNED_PATTERN : QUANTITY_PATTERN).test(text)) {
    if (!allowNegative && text.startsWith("-")) return { ok: false, error: "Cannot be negative" };
    return { ok: false, error: "Enter a number (max 3 decimals)" };
  }
  const value = Number(text);
  if (Math.abs(value) > MAX_QUANTITY) return { ok: false, error: "Too large" };
  return { ok: true, value: value === 0 ? 0 : value };
}

/** Parses a non-negative quantity (zero allowed). */
export function parseQuantity(raw: unknown): QuantityParse {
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
