import type { CountShift } from "./count-shift";
import { vistaKey } from "./vista-products";
import { MILLI, type StoredFigures } from "./vista-sheet";

/**
 * The three Stock Closing Sheets of a business day. Each compares Vista's Cost of
 * Sales Reports (Gold, and Lobby + Lounge, uploaded separately and added together)
 * with the physical closing counts of Gold + Lobby + Lounge added together:
 *  - morning: Vista 9 AM – 6 PM against the morning shift closing (done in the evening);
 *  - evening: Vista 6 PM – 2 AM against the evening shift closing (done at night);
 *  - day:     Vista 9 AM – 2 AM against the evening shift closing (overall for the day).
 * The evening shift carries on with the stock the morning shift left, so its closing is
 * also the day's closing.
 */
export type VistaPeriod = "morning" | "evening" | "day";

export type PeriodInfo = {
  key: VistaPeriod;
  title: string;
  /** Vista report time range to export. */
  hours: string;
  /** Whose physical closing count is compared. */
  shift: CountShift;
  /** Shifts whose receipts and rejections are added into Received and Wastage. */
  movementShifts: CountShift[];
  /** SHIFT cell of the sheet and its tab name. */
  label: string;
};

export const VISTA_PERIODS: PeriodInfo[] = [
  { key: "morning", title: "Morning shift", hours: "9 AM – 6 PM", shift: "MORNING", movementShifts: ["MORNING"], label: "Morning" },
  { key: "evening", title: "Evening shift", hours: "6 PM – 2 AM", shift: "EVENING", movementShifts: ["EVENING"], label: "Evening" },
  { key: "day", title: "Full day (overall)", hours: "9 AM – 2 AM", shift: "EVENING", movementShifts: ["MORNING", "EVENING"], label: "Full Day" },
];

export const isVistaPeriod = (v: unknown): v is VistaPeriod =>
  v === "morning" || v === "evening" || v === "day";

export const periodInfo = (p: VistaPeriod) => VISTA_PERIODS.find((x) => x.key === p)!;

/** Sections whose closing counts are added into the sheet (Kitchen is not on it). */
export const PERIOD_SLUGS = ["gold", "lobby", "lounge"];

const toMilli = (q: number) => Math.round(q * MILLI);

/**
 * Adds the Vista figures of several uploaded reports, product by product (matched by
 * name). A product is in the combined report when it is in any of them; a figure is
 * null only when no report that has the product gives it. Exact (thousandths).
 */
export function combineFigures(uploads: StoredFigures[][], labels: string[] = []): StoredFigures[] {
  const fields = ["opening", "received", "sales", "wastage", "vistaClosing"] as const;
  type Acc = { name: string; inReport: boolean; flags: string[] } & Record<(typeof fields)[number], number | null>;
  const byKey = new Map<string, Acc>();
  const order: string[] = [];
  uploads.forEach((rows, u) => {
    for (const f of rows) {
      const key = vistaKey(f.name);
      let acc = byKey.get(key);
      if (!acc) {
        acc = { name: f.name, inReport: false, flags: [], opening: null, received: null, sales: null, wastage: null, vistaClosing: null };
        byKey.set(key, acc);
        order.push(key);
      }
      const inReport = f.inReport ?? f.vistaClosing !== null;
      if (!inReport) continue;
      acc.inReport = true;
      for (const flag of f.flags ?? []) acc.flags.push(labels[u] ? `${labels[u]}: ${flag}` : flag);
      for (const field of fields) {
        const v = f[field];
        if (v === null || v === undefined) continue;
        acc[field] = (acc[field] ?? 0) + toMilli(v);
      }
    }
  });
  return order.map((key) => {
    const a = byKey.get(key)!;
    const out = (v: number | null) => (v === null ? null : v / MILLI);
    return {
      name: a.name,
      inReport: a.inReport,
      ...(a.flags.length ? { flags: a.flags } : {}),
      opening: out(a.opening),
      received: out(a.received),
      sales: out(a.sales),
      wastage: out(a.wastage),
      vistaClosing: out(a.vistaClosing),
    };
  });
}

/** The part of a staff receipt / rejection entry the sheet needs. */
export type MovementEntry = {
  sectionId: string;
  shift: CountShift;
  productId: string;
  productName: string;
  receipt: number | null;
  rejection: number | null;
};

export type StaffMovements = Map<string, { receipt: number | null; rejection: number | null }>;

/**
 * Adds the staff's receipts and rejections of the given sections and shifts, by
 * product (vistaKey of its current name, else of the name entered). A total is null
 * when nobody entered that figure. Exact (thousandths).
 */
export function sumMovements(opts: {
  movements: MovementEntry[];
  sectionIds: string[];
  shifts: CountShift[];
  /** Product id → current name. */
  productNames: Map<string, string>;
}): StaffMovements {
  const sections = new Set(opts.sectionIds);
  const acc = new Map<string, { receipt: number | null; rejection: number | null }>();
  for (const m of opts.movements) {
    if (!sections.has(m.sectionId) || !opts.shifts.includes(m.shift)) continue;
    const key = vistaKey(opts.productNames.get(m.productId) ?? m.productName);
    const a = acc.get(key) ?? { receipt: null, rejection: null };
    if (m.receipt !== null) a.receipt = (a.receipt ?? 0) + toMilli(m.receipt);
    if (m.rejection !== null) a.rejection = (a.rejection ?? 0) + toMilli(m.rejection);
    acc.set(key, a);
  }
  return new Map(
    [...acc].map(([k, a]) => [
      k,
      {
        receipt: a.receipt === null ? null : a.receipt / MILLI,
        rejection: a.rejection === null ? null : a.rejection / MILLI,
      },
    ]),
  );
}

export type ReceiptDiff = {
  name: string;
  /** Staff receipt (0 when none entered) vs Vista's Received (receipt + transfers + adjustments). */
  staffReceipt: number;
  vistaReceived: number;
  /** Staff rejection (0 when none entered) vs Vista's Wastage. */
  staffRejection: number;
  vistaWastage: number;
};

/**
 * The staff's receipts and rejections checked against Vista's Received and Wastage
 * for the same sections and period: the products where they differ. Blank counts as
 * zero on both sides. Exact (thousandths).
 */
export function receiptCheck(
  rows: { name: string; inReport: boolean; received: number | null; wastage: number | null }[],
  staff: StaffMovements,
): ReceiptDiff[] {
  const out: ReceiptDiff[] = [];
  for (const row of rows) {
    const mine = staff.get(vistaKey(row.name));
    if (!row.inReport && !mine) continue;
    const d: ReceiptDiff = {
      name: row.name,
      staffReceipt: mine?.receipt ?? 0,
      vistaReceived: row.received ?? 0,
      staffRejection: mine?.rejection ?? 0,
      vistaWastage: row.wastage ?? 0,
    };
    if (toMilli(d.staffReceipt) !== toMilli(d.vistaReceived) || toMilli(d.staffRejection) !== toMilli(d.vistaWastage))
      out.push(d);
  }
  return out;
}
