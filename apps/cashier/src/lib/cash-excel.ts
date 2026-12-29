import "server-only";
import ExcelJS from "exceljs";
import { CASH_STATUS_LABEL, COINS, NOTES, noteLabel, type Outcome, outcome } from "@kg/core/cash";
import { buildCashSheet, type CashSheetLine, sheetTotals } from "./cash-sheet";
import { currentResult, type HistoryDay, type HistorySummary, lockedResult, summarizeByPerson, summarizeHistory } from "./cash-history";
import type { AdminCashRow, HistoryPerson } from "./data/cash";
import type { VistaReportView } from "./vista-cash";
import { formatDate, formatDateTime } from "@kg/core/dates";
import { BORDER, FONT, headerRow, styleDataRow, titleBlock } from "./excel";

const MONEY = "#,##,##0.00;-#,##,##0.00";
/** Paise → rupees for a cell (display only; all maths was done in integer paise). */
const rs = (paise: number | null | undefined) => (paise === null || paise === undefined ? null : paise / 100);

const solid = (argb: string): ExcelJS.Fill => ({ type: "pattern", pattern: "solid", fgColor: { argb } });
/** Shortage red, excess amber, balanced green: fill and text colour. */
const OUTCOME_STYLE: Record<Outcome, { fill: ExcelJS.Fill; color: string }> = {
  short: { fill: solid("FFFDE2E2"), color: "FFB91C1C" },
  excess: { fill: solid("FFFEF3C7"), color: "FFB45309" },
  balanced: { fill: solid("FFDCFCE7"), color: "FF15803D" },
};
const paint = (cell: ExcelJS.Cell, diff: number, bold = true) => {
  const st = OUTCOME_STYLE[outcome(diff)];
  cell.fill = st.fill;
  cell.font = { name: FONT, size: 11, bold, color: { argb: st.color } };
};

/**
 * A day's cash & card reconciliation. Once Vista's Cashier Shift Summary is
 * uploaded for the date, only the people in it are listed (see buildCashSheet).
 * One row per person (declared, Vista, differences, result and status) with
 * shortages in red, excesses in amber and balanced in green, a totals row, and
 * a second sheet with each person's note breakdown.
 */
export async function buildCashWorkbook(
  date: string,
  { report, rows }: { report: Pick<VistaReportView, "lines" | "fileName" | "period"> | null; rows: AdminCashRow[] },
): Promise<Buffer> {
  const sheet = buildCashSheet(report, rows);
  const wb = new ExcelJS.Workbook();
  wb.creator = "KG Cinemas Operations Management";
  wb.created = new Date();

  const ws = wb.addWorksheet("Reconciliation", {
    pageSetup: { paperSize: 9, orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
  });
  const labels = [
    "S.No",
    "Staff",
    "Staff ID",
    "Shift",
    "Status",
    "Declared cash",
    "Declared card",
    "Vista cash",
    "Vista card",
    "Cash diff",
    "Card diff",
    "Overall",
    "Result",
  ];
  const width = labels.length;
  ws.columns = [7, 26, 10, 12, 20, 15, 15, 15, 15, 14, 14, 14, 56].map((w) => ({ width: w }));
  const totals = sheetTotals(sheet.lines);
  titleBlock(
    ws,
    [
      "KG Cinemas — Cash & Card Reconciliation",
      `Business date: ${formatDate(date)}`,
      report ? `Vista report: ${report.fileName} · ${report.period}` : "No Vista report uploaded for this date: everyone who declared is listed.",
      `Generated ${formatDateTime(new Date())} (IST)`,
    ],
    width,
  );

  // Summary of the day, coloured like the rows.
  const summary: [string, number | null, number | null][] = [
    ["Total shortage", totals.short, totals.short],
    ["Total excess", totals.excess, totals.excess],
    ["Net (declared − Vista)", totals.net, totals.compared ? totals.net : null],
  ];
  for (const [label, value, diff] of summary) {
    const row = ws.addRow(["", label, "", "", "", rs(value)]);
    ws.mergeCells(row.number, 2, row.number, 5);
    row.getCell(2).font = { name: FONT, size: 11, bold: true };
    const cell = row.getCell(6);
    cell.numFmt = MONEY;
    cell.border = BORDER;
    if (diff !== null) paint(cell, diff);
  }
  const legend = ws.addRow(["", "Colours: red = shortage, amber = excess, green = balanced."]);
  ws.mergeCells(legend.number, 2, legend.number, width);
  legend.getCell(2).font = { name: FONT, size: 10, italic: true, color: { argb: "FF555555" } };
  ws.addRow([]);

  const header = headerRow(ws, labels);
  ws.views = [{ state: "frozen", ySplit: header, xSplit: 2 }];
  ws.autoFilter = { from: { row: header, column: 1 }, to: { row: header, column: width } };
  const money = [6, 7, 8, 9, 10, 11, 12];

  const addLines = (lines: CashSheetLine[]) =>
    lines.forEach((l, i) => {
      const r = l.row;
      const d = r?.declaration ?? null;
      const res = l.result;
      const row = ws.addRow([
        i + 1,
        l.name,
        l.staffId,
        r?.shift ? r.shift.name : r?.weekOff ? "Week off" : "—",
        !r ? "No staff account" : d ? CASH_STATUS_LABEL[d.status] : "NOT SUBMITTED",
        rs(d?.cash),
        rs(d?.card),
        rs(l.vistaCash),
        rs(l.vistaCard),
        rs(res?.cashDiff),
        rs(res?.cardDiff),
        rs(res?.overall),
        !r ? "No staff has this Vista user number as Staff ID" : !d ? "Not submitted" : res ? res.summary : "Vista figures not entered",
      ]);
      styleDataRow(row, i % 2 === 1, money);
      for (const c of money) row.getCell(c).numFmt = MONEY;
      if (res) {
        paint(row.getCell(10), res.cashDiff, false);
        paint(row.getCell(11), res.cardDiff, false);
        paint(row.getCell(12), res.overall);
        const st = OUTCOME_STYLE[res.overallOutcome];
        row.getCell(13).font = { name: FONT, size: 11, bold: true, color: { argb: st.color } };
      }
      if (!d) {
        const red = { name: FONT, size: 11, bold: true, color: { argb: "FFB91C1C" } };
        row.getCell(5).font = red;
        row.getCell(13).font = red;
      } else if (d.status === "LOCKED") row.getCell(5).font = { name: FONT, size: 11, color: { argb: "FF15803D" } };
    });

  addLines(sheet.lines);
  const total = ws.addRow([
    "",
    "Total",
    "",
    "",
    "",
    rs(totals.cash),
    rs(totals.card),
    rs(totals.vistaCash),
    rs(totals.vistaCard),
    "",
    "",
    totals.compared ? rs(totals.net) : null,
    `Net of the ${totals.compared} ${totals.compared === 1 ? "person" : "people"} with both declared and Vista figures.`,
  ]);
  total.eachCell({ includeEmpty: true }, (cell, col) => {
    cell.font = { name: FONT, size: 11, bold: true };
    cell.border = BORDER;
    cell.fill = solid("FFEDEDED");
    if (money.includes(col)) {
      cell.numFmt = MONEY;
      cell.alignment = { horizontal: "right" };
    }
  });
  if (totals.compared) paint(total.getCell(12), totals.net);

  if (sheet.notInReport.length) {
    ws.addRow([]);
    const note = ws.addRow(["", "Declared, but not in Vista's report for this date"]);
    ws.mergeCells(note.number, 2, note.number, width);
    note.getCell(2).font = { name: FONT, size: 11, bold: true, color: { argb: "FFB45309" } };
    addLines(sheet.notInReport);
  }

  const notes = wb.addWorksheet("Notes & coins");
  const noteLabels = [
    "Staff",
    ...NOTES.map((d) => `${noteLabel(d)} (count)`),
    "Coins",
    "Change cash",
    "Vouchers",
    "Cash total",
    "Card",
    "Change cash to",
    "Vouchers to check",
  ];
  notes.columns = [26, ...NOTES.map(() => 12), 13, 13, 13, 15, 15, 22, 15].map((width) => ({ width }));
  titleBlock(notes, ["Notes and coins declared", `Business date: ${formatDate(date)}`], noteLabels.length);
  headerRow(notes, noteLabels);
  [...sheet.lines, ...sheet.notInReport]
    .flatMap((l) => (l.row?.declaration ? [l.row] : []))
    .forEach((r, i) => {
      const d = r.declaration!;
      const row = notes.addRow([
        r.fullName,
        ...NOTES.map((n) => d.counts[n] ?? 0),
        rs(d.counts[COINS] ?? 0),
        rs(d.change),
        rs(d.voucher),
        rs(d.cash),
        rs(d.card),
        d.change > 0 ? (r.changeTo ?? "") : "",
        d.vouchers.filter((v) => v.status === "PENDING").length || "",
      ]);
      const moneyCols = [NOTES.length + 2, NOTES.length + 3, NOTES.length + 4, NOTES.length + 5, NOTES.length + 6];
      styleDataRow(row, i % 2 === 1, [...NOTES.map((_, k) => k + 2), ...moneyCols]);
      for (const c of moneyCols) row.getCell(c).numFmt = MONEY;
    });

  return Buffer.from(await wb.xlsx.writeBuffer());
}

export const cashFileName = (date: string) => `Cash-Card_${formatDate(date)}.xlsx`;

/* ------------------------------------------------------------------ */
/* Cash history over a range                                           */
/* ------------------------------------------------------------------ */

/**
 * Cash closing history over a range: a "People" sheet (each person's shortage,
 * excess and overall over locked days, biggest shortage first, with totals) and a
 * "Days" sheet (every person-day: declared, Vista, differences and status).
 */
export async function buildCashHistoryWorkbook({
  label,
  from,
  to,
  days,
  people,
}: {
  label: string;
  from: string;
  to: string;
  days: HistoryDay[];
  people: HistoryPerson[];
}): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "KG Cinemas Operations Management";
  wb.created = new Date();
  const name = new Map(people.map((p) => [p.userId, p]));
  const title = (sheet: string) => [
    `KG Cinemas — Cash History (${sheet})`,
    `${label} · ${formatDate(from)} to ${formatDate(to)}`,
    "Only locked days are added up. Overall = declared − Vista (cash and card together): below zero is a shortage.",
    `Generated ${formatDateTime(new Date())} (IST)`,
  ];

  // People
  const ws = wb.addWorksheet("People", { pageSetup: { paperSize: 9, orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0 } });
  const labels = [
    "S.No",
    "Name",
    "Staff ID",
    "Role",
    "Declared days",
    "Locked days",
    "Short days",
    "Shortage",
    "Excess days",
    "Excess",
    "Cash net",
    "Card net",
    "Overall",
    "Not locked",
    "Not declared",
  ];
  ws.columns = [7, 26, 10, 14, 10, 10, 10, 14, 10, 14, 14, 14, 14, 11, 11].map((width) => ({ width }));
  titleBlock(ws, title("people"), labels.length);
  const header = headerRow(ws, labels);
  ws.views = [{ state: "frozen", ySplit: header, xSplit: 2 }];
  ws.autoFilter = { from: { row: header, column: 1 }, to: { row: header, column: labels.length } };
  const money = [8, 10, 11, 12, 13];
  const byPerson = summarizeByPerson(days);
  const rows = [...byPerson]
    .map(([id, s]) => ({ p: name.get(id), s }))
    .sort((a, b) => a.s.net - b.s.net || (a.p?.fullName ?? "").localeCompare(b.p?.fullName ?? ""));
  const line = (s: HistorySummary) => [
    s.declared,
    s.locked,
    s.shortDays,
    rs(s.shortage),
    s.excessDays,
    rs(s.excess),
    rs(s.cashNet),
    rs(s.cardNet),
    s.locked ? rs(s.net) : null,
    s.waiting,
    s.notDeclared,
  ];
  rows.forEach(({ p, s }, i) => {
    const row = ws.addRow([i + 1, p?.fullName ?? "", p?.username ?? "", p?.roleName ?? "", ...line(s)]);
    styleDataRow(row, i % 2 === 1, [5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]);
    for (const c of money) row.getCell(c).numFmt = MONEY;
    if (s.shortage) row.getCell(8).font = { name: FONT, size: 11, bold: true, color: { argb: OUTCOME_STYLE.short.color } };
    if (s.excess) row.getCell(10).font = { name: FONT, size: 11, bold: true, color: { argb: OUTCOME_STYLE.excess.color } };
    if (s.locked) {
      paint(row.getCell(11), s.cashNet, false);
      paint(row.getCell(12), s.cardNet, false);
      paint(row.getCell(13), s.net);
    }
  });
  const all = summarizeHistory(days);
  const total = ws.addRow(["", `Total · ${rows.length} ${rows.length === 1 ? "person" : "people"}`, "", "", ...line(all)]);
  total.eachCell({ includeEmpty: true }, (cell, col) => {
    cell.font = { name: FONT, size: 11, bold: true };
    cell.border = BORDER;
    cell.fill = solid("FFEDEDED");
    if (money.includes(col)) {
      cell.numFmt = MONEY;
      cell.alignment = { horizontal: "right" };
    }
  });
  if (all.locked) paint(total.getCell(13), all.net);

  // Days
  const dws = wb.addWorksheet("Days", { pageSetup: { paperSize: 9, orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0 } });
  const dLabels = [
    "Date",
    "Name",
    "Staff ID",
    "Status",
    "Declared cash",
    "Declared card",
    "Vista cash",
    "Vista card",
    "Cash diff",
    "Card diff",
    "Overall",
    "Counted",
  ];
  dws.columns = [12, 26, 10, 20, 15, 15, 15, 15, 14, 14, 14, 10].map((width) => ({ width }));
  titleBlock(dws, title("days"), dLabels.length);
  const dHeader = headerRow(dws, dLabels);
  dws.views = [{ state: "frozen", ySplit: dHeader, xSplit: 2 }];
  dws.autoFilter = { from: { row: dHeader, column: 1 }, to: { row: dHeader, column: dLabels.length } };
  const dMoney = [5, 6, 7, 8, 9, 10, 11];
  [...days]
    .sort((a, b) => b.businessDate.localeCompare(a.businessDate) || (name.get(a.userId)?.fullName ?? "").localeCompare(name.get(b.userId)?.fullName ?? ""))
    .forEach((d, i) => {
      const p = name.get(d.userId);
      const r = currentResult(d);
      const counted = lockedResult(d) !== null;
      const row = dws.addRow([
        formatDate(d.businessDate),
        p?.fullName ?? "",
        p?.username ?? "",
        d.status ? CASH_STATUS_LABEL[d.status] : "NOT DECLARED",
        d.status ? rs(d.cash) : null,
        d.status ? rs(d.card) : null,
        rs(d.vistaCash),
        rs(d.vistaCard),
        rs(r?.cashDiff),
        rs(r?.cardDiff),
        rs(r?.overall),
        counted ? "Yes" : "No",
      ]);
      styleDataRow(row, i % 2 === 1, dMoney);
      for (const c of dMoney) row.getCell(c).numFmt = MONEY;
      if (r && counted) {
        paint(row.getCell(9), r.cashDiff, false);
        paint(row.getCell(10), r.cardDiff, false);
        paint(row.getCell(11), r.overall);
      }
      if (!d.status) row.getCell(4).font = { name: FONT, size: 11, bold: true, color: { argb: OUTCOME_STYLE.short.color } };
    });

  return Buffer.from(await wb.xlsx.writeBuffer());
}

export const cashHistoryFileName = (from: string, to: string, who?: string) =>
  `Cash-History_${who ? `${who.replace(/[^\w-]+/g, "")}_` : ""}${formatDate(from)}${from === to ? "" : `_to_${formatDate(to)}`}.xlsx`;
