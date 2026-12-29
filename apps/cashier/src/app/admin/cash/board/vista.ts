import { amountText, parseOptionalAmount } from "@kg/core/cash";
import type { AdminCashRow } from "@/lib/data/cash";

export type Field = "cash" | "card";
export type VistaText = Record<Field, string>;
export type SaveState = "saving" | "saved" | "error" | "invalid";

export const serverText = (row: AdminCashRow): VistaText => ({
  cash: amountText(row.recon?.expectedCash ?? null),
  card: amountText(row.recon?.expectedCard ?? null),
});
export const sameText = (a: string, b: string) => {
  const pa = parseOptionalAmount(a);
  const pb = parseOptionalAmount(b);
  return pa.ok && pb.ok ? pa.value === pb.value : a === b;
};

/** Vista figures can be typed until a request is sent (and never once locked), never by the person themselves. */
export const vistaEditable = (r: AdminCashRow, canEdit: boolean) =>
  canEdit && !r.own && ((!r.declaration && !r.weekOff) || r.declaration?.status === "SUBMITTED");
