import { reconcile, type Reconciliation } from "@kg/core/cash";
import type { AdminCashRow } from "./data/cash";
import type { VistaReportLine, VistaReportView } from "./vista-cash";

/** One line of the day's cash & card sheet (the Excel). Money in paise. */
export type CashSheetLine = {
  name: string;
  /** Staff ID (= Vista user number). */
  staffId: string;
  /** The staff member's row on the board; null for a Vista user with no staff account. */
  row: AdminCashRow | null;
  declared: { cash: number; card: number } | null;
  vistaCash: number | null;
  vistaCard: number | null;
  /** Declared − Vista, once both sides are known. */
  result: Reconciliation | null;
};

export type CashSheet = {
  /** With a Vista report: its users only. Without: everyone who declared or has Vista figures. */
  lines: CashSheetLine[];
  /** With a report: people who declared but are not in it (kept apart so no declared money is lost). */
  notInReport: CashSheetLine[];
};

function lineOf(row: AdminCashRow | null, vista: VistaReportLine | null): CashSheetLine {
  const d = row?.declaration ?? null;
  // The figures the admin confirmed win; the report's own figures fill any gap.
  const vistaCash = row?.recon?.expectedCash ?? vista?.cash ?? null;
  const vistaCard = row?.recon?.expectedCard ?? vista?.card ?? null;
  return {
    name: row?.fullName ?? vista?.vistaName ?? "",
    staffId: row?.username ?? vista?.vistaId ?? "",
    row,
    declared: d ? { cash: d.cash, card: d.card } : null,
    vistaCash,
    vistaCard,
    result: d && vistaCash !== null && vistaCard !== null ? reconcile(d, { cash: vistaCash, card: vistaCard }) : null,
  };
}

const byName = (a: CashSheetLine, b: CashSheetLine) => a.name.localeCompare(b.name);

/**
 * Who goes in the day's Excel. Once Vista's Cashier Shift Summary is uploaded
 * for the date, only the people in it (with cash or card) are listed, in name
 * order; anyone who declared without being in it is listed apart.
 */
export function buildCashSheet(report: Pick<VistaReportView, "lines"> | null, rows: AdminCashRow[]): CashSheet {
  if (!report) {
    const lines = rows.filter((r) => r.declaration || r.recon?.expectedCash != null || r.recon?.expectedCard != null).map((r) => lineOf(r, null));
    return { lines: lines.sort(byName), notInReport: [] };
  }
  const inReport = new Set<string>();
  const lines = report.lines
    .filter((l) => l.cash !== 0 || l.card !== 0)
    .map((l) => {
      const row = l.userId ? (rows.find((r) => r.userId === l.userId) ?? null) : null;
      if (row) inReport.add(row.userId);
      return lineOf(row, l);
    });
  const notInReport = rows.filter((r) => r.declaration && !inReport.has(r.userId)).map((r) => lineOf(r, null));
  return { lines: lines.sort(byName), notInReport: notInReport.sort(byName) };
}

/** Sum of the lines' figures (paise): what was declared, what Vista says, and the shortages and excesses. */
export function sheetTotals(lines: CashSheetLine[]) {
  const t = { cash: 0, card: 0, vistaCash: 0, vistaCard: 0, short: 0, excess: 0, net: 0, compared: 0 };
  for (const l of lines) {
    if (l.declared) {
      t.cash += l.declared.cash;
      t.card += l.declared.card;
    }
    t.vistaCash += l.vistaCash ?? 0;
    t.vistaCard += l.vistaCard ?? 0;
    if (l.result) {
      t.compared++;
      t.net += l.result.overall;
      if (l.result.overallOutcome === "short") t.short += l.result.overall;
      if (l.result.overallOutcome === "excess") t.excess += l.result.overall;
    }
  }
  return t;
}
