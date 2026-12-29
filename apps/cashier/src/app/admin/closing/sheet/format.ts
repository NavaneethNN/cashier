import { formatQuantity } from "@kg/core/quantity";

export const q = (n: number | null) => formatQuantity(n);

export const signed = (n: number) => (n > 0 ? `+${q(n)}` : q(n));

export const milli = (n: number | null) => Math.round((n ?? 0) * 1000);

/** Shows a figure or the note as text (a note as typed, a figure in the table's format). */
export const show = (v: number | string | null) => (v === null ? "" : typeof v === "string" ? v : q(v));

/** "Short 1" / "Excess 2" / "Balanced" for a variance. */
export const varianceWords = (v: number) => (v < 0 ? `Short ${q(-v)}` : v > 0 ? `Excess ${q(v)}` : "Balanced");
