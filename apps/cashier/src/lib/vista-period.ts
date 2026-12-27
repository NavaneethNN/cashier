import type { CountShift } from "./count-shift";
import { type OperationMode, previousPeriod } from "./operation-mode";
import { vistaKey } from "./vista-products";
import { MILLI, type StoredFigures } from "./vista-sheet";

/**
 * The three Stock Closing periods of a business day. In each, every location's sheet
 * (Gold, Lobby + Lounge, Kitchen) compares its Vista Cost of Sales report with its
 * physical closing counts, and the overall sheet adds all the reports and all the
 * counts (Gold + Lobby + Lounge + Kitchen):
 *  - morning: Vista's morning report against the morning shift closing (done in the evening);
 *  - evening: Vista's evening report against the evening shift closing (done at night);
 *  - day:     Vista's full-day report against the evening shift closing (overall for the day).
 * No clock times are shown for the periods (the owner's choice).
 * The evening shift carries on with the stock the morning shift left, so its closing is
 * also the day's closing.
 */
export type VistaPeriod = "morning" | "evening" | "day";

export type PeriodInfo = {
  key: VistaPeriod;
  title: string;
  /** Whose physical closing count is compared. */
  shift: CountShift;
  /** Shifts whose receipts and rejections are added into Received and Wastage. */
  movementShifts: CountShift[];
  /** SHIFT cell of the sheet and its tab name. */
  label: string;
};

export const VISTA_PERIODS: PeriodInfo[] = [
  { key: "morning", title: "Morning shift", shift: "MORNING", movementShifts: ["MORNING"], label: "Morning" },
  { key: "evening", title: "Evening shift", shift: "EVENING", movementShifts: ["EVENING"], label: "Evening" },
  { key: "day", title: "Full day (overall)", shift: "EVENING", movementShifts: ["MORNING", "EVENING"], label: "Full Day" },
];

export const isVistaPeriod = (v: unknown): v is VistaPeriod =>
  v === "morning" || v === "evening" || v === "day";

export const periodInfo = (p: VistaPeriod) => VISTA_PERIODS.find((x) => x.key === p)!;

/**
 * The shift whose differences show in a sheet's Prev. shift difference: in shift-wise
 * mode (the default) the shift whose Vista closing is this period's Vista opening:
 * yesterday's evening for a morning (and for a full day), this morning for an evening.
 * Day-wise: the same period on the day before (see operation-mode.ts).
 */
export function previousShift(date: string, period: VistaPeriod, mode: OperationMode = "shift"): { date: string; period: VistaPeriod } {
  return previousPeriod(mode, date, period);
}

const toMilli = (q: number) => Math.round(q * MILLI);

const inReportOf = (f: StoredFigures) => f.inReport ?? f.vistaClosing !== null;

/**
 * Adds the Vista figures of several uploaded reports, product by product (matched by
 * name). A product is in the combined report when it is in any of them; a figure is
 * null only when no report that has the product gives it. Received's split (Receipt,
 * Transfers, Adjustments) is kept only when every report that has the product gives
 * it, so the three still add up to Received. Exact (thousandths).
 */
export function combineFigures(uploads: StoredFigures[][], labels: string[] = []): StoredFigures[] {
  const fields = ["opening", "received", "sales", "wastage", "vistaClosing"] as const;
  const splitFields = ["receipt", "transfers", "adjustments"] as const;
  type Acc = { name: string; inReport: boolean; flags: string[]; split: boolean } & Record<
    (typeof fields)[number] | (typeof splitFields)[number],
    number | null
  >;
  const byKey = new Map<string, Acc>();
  const order: string[] = [];
  uploads.forEach((rows, u) => {
    for (const f of rows) {
      const key = vistaKey(f.name);
      let acc = byKey.get(key);
      if (!acc) {
        acc = {
          name: f.name,
          inReport: false,
          flags: [],
          split: true,
          opening: null,
          received: null,
          sales: null,
          wastage: null,
          vistaClosing: null,
          receipt: null,
          transfers: null,
          adjustments: null,
        };
        byKey.set(key, acc);
        order.push(key);
      }
      if (!inReportOf(f)) continue;
      acc.inReport = true;
      for (const flag of f.flags ?? []) acc.flags.push(labels[u] ? `${labels[u]}: ${flag}` : flag);
      for (const field of fields) {
        const v = f[field];
        if (v === null || v === undefined) continue;
        acc[field] = (acc[field] ?? 0) + toMilli(v);
      }
      if (splitFields.some((field) => typeof f[field] !== "number")) acc.split = false;
      else for (const field of splitFields) acc[field] = (acc[field] ?? 0) + toMilli(f[field]!);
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
      ...(a.inReport && a.split ? { receipt: out(a.receipt), transfers: out(a.transfers), adjustments: out(a.adjustments) } : {}),
    };
  });
}

/**
 * The products (by vistaKey) whose figures in the Lobby report go on the Kitchen sheet
 * instead of the Lobby sheet, so that every figure of the Lobby report is on exactly one
 * of the two sheets and the overall sheet adds it once:
 *  - while the Lobby sheet is locked: what it left out when it was locked (a Lobby sheet
 *    locked before the Kitchen had a sheet left nothing out);
 *  - else while the Kitchen sheet is locked: what it took when it was locked;
 *  - else the Kitchen's own products (`kitchenOnly`: ticked for the Kitchen and not for
 *    Lobby or Lounge) that are in the Lobby report.
 */
export function kitchenFromLobby(opts: {
  lobbyReport: StoredFigures[] | null;
  lobbyLocked: { rows: { name: string; inReport: boolean }[] } | null;
  kitchenLocked: { fromLobby?: string[] } | null;
  kitchenOnly: Set<string>;
}): Set<string> {
  const inLobbyReport = new Set((opts.lobbyReport ?? []).filter(inReportOf).map((f) => vistaKey(f.name)));
  if (opts.lobbyLocked) {
    const shown = new Set(opts.lobbyLocked.rows.filter((r) => r.inReport).map((r) => vistaKey(r.name)));
    return new Set([...inLobbyReport].filter((k) => !shown.has(k)));
  }
  if (opts.kitchenLocked) return new Set((opts.kitchenLocked.fromLobby ?? []).map(vistaKey));
  return new Set([...inLobbyReport].filter((k) => opts.kitchenOnly.has(k)));
}

/**
 * The Lobby report split between the two sheets: `lobby` is the report without the
 * products in `toKitchen` (shown as not in the report), `kitchen` holds only those.
 */
export function splitReport(rows: StoredFigures[], toKitchen: Set<string>): { lobby: StoredFigures[]; kitchen: StoredFigures[] } {
  const moved = (f: StoredFigures) => toKitchen.has(vistaKey(f.name));
  return {
    lobby: rows.map((f) =>
      moved(f) ? { name: f.name, inReport: false, opening: null, received: null, sales: null, wastage: null, vistaClosing: null } : f,
    ),
    kitchen: rows.filter(moved),
  };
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
