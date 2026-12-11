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
  /** SHIFT cell of the sheet and its tab name. */
  label: string;
};

export const VISTA_PERIODS: PeriodInfo[] = [
  { key: "morning", title: "Morning shift", hours: "9 AM – 6 PM", shift: "MORNING", label: "Morning" },
  { key: "evening", title: "Evening shift", hours: "6 PM – 2 AM", shift: "EVENING", label: "Evening" },
  { key: "day", title: "Full day (overall)", hours: "9 AM – 2 AM", shift: "EVENING", label: "Full Day" },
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
export function combineFigures(uploads: StoredFigures[][]): StoredFigures[] {
  const fields = ["opening", "received", "sales", "wastage", "vistaClosing"] as const;
  type Acc = { name: string; inReport: boolean } & Record<(typeof fields)[number], number | null>;
  const byKey = new Map<string, Acc>();
  const order: string[] = [];
  for (const rows of uploads) {
    for (const f of rows) {
      const key = vistaKey(f.name);
      let acc = byKey.get(key);
      if (!acc) {
        acc = { name: f.name, inReport: false, opening: null, received: null, sales: null, wastage: null, vistaClosing: null };
        byKey.set(key, acc);
        order.push(key);
      }
      const inReport = f.inReport ?? f.vistaClosing !== null;
      if (!inReport) continue;
      acc.inReport = true;
      for (const field of fields) {
        const v = f[field];
        if (v === null || v === undefined) continue;
        acc[field] = (acc[field] ?? 0) + toMilli(v);
      }
    }
  }
  return order.map((key) => {
    const a = byKey.get(key)!;
    const out = (v: number | null) => (v === null ? null : v / MILLI);
    return {
      name: a.name,
      inReport: a.inReport,
      opening: out(a.opening),
      received: out(a.received),
      sales: out(a.sales),
      wastage: out(a.wastage),
      vistaClosing: out(a.vistaClosing),
    };
  });
}
