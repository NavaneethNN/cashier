import type { LiveField } from "@/lib/closing-live";
import type { AdjustField, Tone } from "@/lib/closing-sheet";
import { previousSheetsText } from "@/lib/operation-mode";
import type { SheetViewData } from "./types";

/** Row and cell colours: red for a shortage, white when it balances, green for an excess. */
export const ROW_TONE: Record<Tone, string> = {
  short: "bg-red-50",
  excess: "bg-emerald-50",
  even: "bg-white",
  none: "bg-white",
};

export const CELL_TONE: Record<Tone, string> = {
  short: "bg-red-100 text-red-900",
  excess: "bg-emerald-100 text-emerald-900",
  even: "bg-white text-foreground",
  none: "bg-white text-foreground",
};

export const BAR_TONE: Record<Tone, string> = {
  short: "bg-red-500",
  excess: "bg-emerald-500",
  even: "bg-slate-200",
  none: "bg-transparent",
};

/**
 * The table's columns after Sl. No and Item description: the columns of the
 * downloaded Stock Closing Sheet, in its order, with Vista's Transfers and Adjustments
 * (which make up Received with the report's Receipt) and the staff's Receipt and
 * Rejection beside the figures they are checked against. Every column can be changed
 * (`field`) but Total and Variance, the sheet's formulas, which follow the figures they
 * are made of, and Prev. shift difference, which comes from the previous shift's sheet
 * (its header holds the sheet's checkbox that takes it off the variance).
 */
export const COLUMNS: { key: string; label: string; sub?: string; staff?: boolean; className?: string; field?: AdjustField; formula?: string }[] = [
  { key: "opening", label: "Opening", sub: "stock", field: "opening" },
  { key: "transfers", label: "Transfers", sub: "Vista", field: "transfers" },
  { key: "adjustments", label: "Adjustments", sub: "Vista", field: "adjustments" },
  { key: "staffReceipt", label: "Receipt", sub: "staff", staff: true, field: "receipt" },
  { key: "complimentary", label: "Compli-", sub: "mentary", field: "complimentary" },
  { key: "wastage", label: "Wastage", field: "wastage" },
  { key: "staffRejection", label: "Rejection", sub: "staff", staff: true, field: "rejection" },
  { key: "total", label: "Total", sub: "= Opening + Received", formula: "Opening + Received (Transfers + Adjustments)" },
  { key: "sales", label: "Sales", field: "sales" },
  { key: "vistaClosing", label: "Vista", sub: "closing", field: "vistaClosing" },
  { key: "physical", label: "Physical", sub: "closing", className: "min-w-24", field: "physical" },
  { key: "prevShortage", label: "Prev. shift", sub: "difference", className: "min-w-28" },
  { key: "variance", label: "Vista variance", sub: "= Physical − Vista", className: "min-w-28", formula: "Physical closing − Vista closing" },
  { key: "physicalOpening", label: "Physical", sub: "opening", className: "min-w-24" },
  {
    key: "physicalVariance",
    label: "Physical variance",
    sub: "= Phys. − (Opening + Rec. − Sales − Wast.)",
    className: "min-w-32",
    formula: "Physical closing − (Physical opening + Received − Sales − Wastage)",
  },
  { key: "returnToStore", label: "Return", sub: "to store", field: "returnToStore" },
  { key: "remarks", label: "Remarks", className: "min-w-44 text-left", field: "note" },
];

export type SheetColumn = (typeof COLUMNS)[number];

/**
 * The table's columns as one sheet shows them: COLUMNS without the hidden ones (see
 * src/lib/closing-columns.ts), each with its index in the grid (0 = Sl., 1 = Item
 * description, then the columns shown). Hiding a column never changes a figure.
 */
export type ColumnLayout = {
  columns: SheetColumn[];
  /** Index of each shown column (a hidden column has none). */
  col: Partial<Record<string, number>>;
  lastCol: number;
  physicalCol: number;
  /** The columns the admin can change, by index. */
  editFields: Partial<Record<number, AdjustField>>;
  /** The column at an index ("sl", "item", a column key), or null outside the table. */
  keyAt: (col: number) => string | null;
  shows: (key: string) => boolean;
};

/** Cells the keyboard moves between: Item description to Remarks (Sl. is skipped; phones hide it). */
export const FIRST_COL = 1;

export function columnLayout(hidden: ReadonlySet<string> = new Set()): ColumnLayout {
  const columns = COLUMNS.filter((c) => !hidden.has(c.key));
  const col: Partial<Record<string, number>> = Object.fromEntries(columns.map((c, i) => [c.key, i + 2]));
  return {
    columns,
    col,
    lastCol: columns.length + 1,
    physicalCol: col.physical!,
    editFields: Object.fromEntries(columns.flatMap((c, i) => (c.field ? [[i + 2, c.field]] : []))),
    keyAt: (c) => (c === 0 ? "sl" : c === 1 ? "item" : (columns[c - 2]?.key ?? null)),
    shows: (key) => key in col,
  };
}

/** Every column shown. */
export const FULL_LAYOUT = columnLayout();

/** Where a column key is in a layout (falls back to Item description when that column is hidden). */
export const colOf = (layout: ColumnLayout, key: string): number => (key === "sl" ? 0 : key === "item" ? FIRST_COL : (layout.col[key] ?? FIRST_COL));

export const FIELD_LABEL: Record<AdjustField, string> = {
  opening: "Opening stock",
  transfers: "Transfers (Vista)",
  adjustments: "Adjustments (Vista)",
  receipt: "Receipt (staff)",
  complimentary: "Complimentary",
  wastage: "Wastage",
  rejection: "Rejection (staff)",
  sales: "Sales",
  vistaClosing: "Vista closing",
  physical: "Physical closing",
  returnToStore: "Return to store",
  note: "Note",
};

/** Where a column's figure comes from before the admin changes it, for the reset button and the line under a changed figure. */
export const ORIGIN: Record<AdjustField, "staff" | "Vista" | null> = {
  opening: "Vista",
  transfers: "Vista",
  adjustments: "Vista",
  receipt: "staff",
  complimentary: null,
  wastage: "Vista",
  rejection: "staff",
  sales: "Vista",
  vistaClosing: "Vista",
  physical: "staff",
  returnToStore: null,
  note: null,
};

/** The reset button under a changed value: back to what the staff counted or entered, or to Vista's figure. */
export const RESET_LABEL: Record<AdjustField, string> = {
  opening: "Vista",
  transfers: "Vista",
  adjustments: "Vista",
  receipt: "Staff entry",
  complimentary: "Clear",
  wastage: "Vista",
  rejection: "Staff entry",
  sales: "Vista",
  vistaClosing: "Vista",
  physical: "Staff count",
  returnToStore: "Clear",
  note: "Clear note",
};

/** The selected cell's frame, Excel's green. */
export const ACTIVE_CELL = "outline-2 -outline-offset-2 outline-emerald-600";

/** The figures that change from outside the sheet, and the column each is highlighted in when it does. */
export const LIVE_FIELDS: LiveField[] = ["physical", "receipt", "rejection", "opening"];

export const FIELD_FLASH: Partial<Record<AdjustField, LiveField>> = { physical: "physical", receipt: "receipt", rejection: "rejection" };

/** Some difference of the previous shift is taken off this sheet's variances. */
export const carrying = (data: SheetViewData) => (data.kind === "location" ? data.carry : data.carry.length > 0);

/** A column's header sub-line and tooltip; Prev. shift difference and Variance follow the checkbox. */
export function headOf(c: (typeof COLUMNS)[number], data: SheetViewData): { sub?: string; title?: string } {
  const on = carrying(data);
  if (c.key === "prevShortage") {
    const from = previousSheetsText(data.previous, data.kind === "location" ? data.title : null);
    return {
      sub: data.kind === "location" ? "difference" : on ? `taken off: ${data.carry.join(", ")}` : "difference",
      title: `Difference on ${from} (Physical − Vista closing: shortage −, excess +). Its Vista closing is this shift's Vista opening, so the same difference shows again here unless it is taken off. ${
        data.kind === "location"
          ? "Tick to take it off each variance."
          : "Taken off where a sheet's box is ticked. Tick here to take it off on every open sheet."
      }`,
    };
  }
  if (c.key === "variance" && on)
    return {
      sub: "= Physical − Vista − Prev.",
      title:
        data.kind === "location"
          ? "Formula: Physical closing − Vista closing − Prev. shift difference"
          : `Formula: Physical closing − Vista closing − Prev. shift difference of ${data.carry.join(", ")}`,
    };
  return { sub: c.sub, title: c.formula ? `Formula: ${c.formula}` : undefined };
}
