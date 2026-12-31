import type { AdjustField, ClosingRow } from "./closing-sheet";

/**
 * The Stock Closing table's columns that the admin can hide (Admin → Settings → Stock →
 * Closing sheet columns). They were never filled on any sheet from the first day, so they
 * start hidden; each one can be shown again in Settings.
 *
 * Hiding a column only takes it off the screen: every figure, total, variance, check and
 * the downloaded sheet are worked out as before. And a hidden column still shows on any
 * sheet that has a figure in it (or a change the admin saved in it), so nothing entered is
 * ever out of sight.
 *
 * Pure (client-safe), so it is unit-tested.
 */
export const OPTIONAL_COLUMNS = ["adjustments", "staffReceipt", "complimentary", "staffRejection", "returnToStore"] as const;
export type OptionalColumn = (typeof OPTIONAL_COLUMNS)[number];

export const isOptionalColumn = (v: unknown): v is OptionalColumn => OPTIONAL_COLUMNS.includes(v as OptionalColumn);

/** The app_settings key of the setting. */
export const CLOSING_COLUMNS_KEY = "closing_columns";

/** Each column's name in Settings, what it holds, and the adjustment field it is edited as. */
export const OPTIONAL_COLUMN_INFO: Record<OptionalColumn, { label: string; description: string; field: AdjustField }> = {
  adjustments: { label: "Adjustments (Vista)", description: "Vista's stock adjustments, part of Received", field: "adjustments" },
  staffReceipt: { label: "Receipt (staff)", description: "Stock received as the staff entered it, checked against Vista's Received", field: "receipt" },
  complimentary: { label: "Complimentary", description: "Items given free, typed in by the admin", field: "complimentary" },
  staffRejection: { label: "Rejection (staff)", description: "Stock rejected as the staff entered it, checked against Vista's Wastage", field: "rejection" },
  returnToStore: { label: "Return to store", description: "Stock sent back to the store, typed in by the admin", field: "returnToStore" },
};

export type ClosingColumnsSetting = {
  /** The optional columns the admin turned on (every other one is hidden unless a sheet has a figure in it). */
  shown: OptionalColumn[];
  since: string | null;
  byName: string | null;
};

/** The stored setting, or the default (every optional column hidden) when there is none. */
export function readClosingColumns(value: unknown): ClosingColumnsSetting {
  const v = (value && typeof value === "object" ? value : {}) as { shown?: unknown; since?: unknown; byName?: unknown };
  const shown = Array.isArray(v.shown) ? OPTIONAL_COLUMNS.filter((c) => (v.shown as unknown[]).includes(c)) : [];
  const since = typeof v.since === "string" && !Number.isNaN(Date.parse(v.since)) ? v.since : null;
  return { shown, since, byName: typeof v.byName === "string" ? v.byName : null };
}

/** A row's figure in an optional column, as the sheet shows it. */
const figureOf = (row: ClosingRow, column: OptionalColumn): number | null => {
  switch (column) {
    case "adjustments":
      return row.adjustments;
    case "staffReceipt":
      return row.staffReceipt;
    case "complimentary":
      return row.complimentary;
    case "staffRejection":
      return row.staffRejection;
    case "returnToStore":
      return row.returnToStore;
  }
};

/** The sheet has a figure other than 0 in the column, or the admin saved a change in it, on some row. */
export function columnInUse(rows: readonly ClosingRow[], column: OptionalColumn): boolean {
  const field = OPTIONAL_COLUMN_INFO[column].field;
  return rows.some((row) => {
    const n = figureOf(row, column);
    return (n !== null && n !== 0) || (row.changed ?? []).includes(field);
  });
}

/** The optional columns a sheet hides: those not turned on in Settings and with nothing in them on this sheet. */
export function hiddenColumns(shown: readonly OptionalColumn[], rows: readonly ClosingRow[]): Set<OptionalColumn> {
  return new Set(OPTIONAL_COLUMNS.filter((c) => !shown.includes(c) && !columnInUse(rows, c)));
}
