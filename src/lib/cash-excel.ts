import "server-only";
import ExcelJS from "exceljs";
import { CASH_STATUS_LABEL, COINS, NOTES, noteLabel, reconcile } from "./cash";
import type { AdminCashRow } from "./data/cash";
import { formatDate, formatDateTime } from "./dates";
import { BORDER, FONT, headerRow, styleDataRow, titleBlock } from "./excel";


const MONEY = "#,##,##0.00;[Red]-#,##,##0.00";
/** Paise → rupees for a cell (display only; all maths was done in integer paise). */
const rs = (paise: number | null | undefined) => (paise === null || paise === undefined ? null : paise / 100);

/**
 * A day's cash & card reconciliation: one row per person (declared, Vista,
 * differences, result and status), a totals row, and a second sheet with each
 * person's note breakdown.
 */
export async function buildCashWorkbook(date: string, rows: AdminCashRow[]): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "KG Cinemas Stock Management System";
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
  ws.columns = [8, 26, 10, 10, 22, 15, 15, 15, 15, 13, 13, 13, 60].map((width) => ({ width }));
  titleBlock(ws, ["KG Cinemas — Cash & Card Reconciliation", `Business date: ${formatDate(date)}`, `Generated ${formatDateTime(new Date())} (IST)`], labels.length);
  headerRow(ws, labels);
  const money = [6, 7, 8, 9, 10, 11, 12];
  const totals = { cash: 0, card: 0, vCash: 0, vCard: 0, overall: 0 };
  rows.forEach((r, i) => {
    const d = r.declaration;
    const vc = r.recon?.expectedCash ?? null;
    const vk = r.recon?.expectedCard ?? null;
    const res = d && vc !== null && vk !== null ? reconcile(d, { cash: vc, card: vk }) : null;
    if (d) {
      totals.cash += d.cash;
      totals.card += d.card;
    }
    if (vc !== null) totals.vCash += vc;
    if (vk !== null) totals.vCard += vk;
    if (res) totals.overall += res.overall;
    const row = ws.addRow([
      i + 1,
      r.fullName,
      r.username,
      r.shift ? r.shift.name : r.weekOff ? "Week off" : "—",
      d ? CASH_STATUS_LABEL[d.status] : "NOT SUBMITTED",
      rs(d?.cash),
      rs(d?.card),
      rs(vc),
      rs(vk),
      rs(res?.cashDiff),
      rs(res?.cardDiff),
      rs(res?.overall),
      !d ? "Not submitted" : res ? res.summary : "Vista figures not entered",
    ]);
    styleDataRow(row, i % 2 === 1, money);
    for (const c of money) row.getCell(c).numFmt = MONEY;
    if (!d) row.getCell(5).font = { name: FONT, size: 11, bold: true, color: { argb: "FFB91C1C" } };
  });
  const total = ws.addRow([
    "",
    "Total",
    "",
    "",
    "",
    rs(totals.cash),
    rs(totals.card),
    rs(totals.vCash),
    rs(totals.vCard),
    "",
    "",
    rs(totals.overall),
    "Overall is the net of everyone with both Vista figures entered.",
  ]);
  total.eachCell({ includeEmpty: true }, (cell, col) => {
    cell.font = { name: FONT, size: 11, bold: true };
    cell.border = BORDER;
    if (money.includes(col)) cell.numFmt = MONEY;
  });

  const notes = wb.addWorksheet("Notes & coins");
  const noteLabels = ["Staff", ...NOTES.map((d) => `${noteLabel(d)} (count)`), "Coins", "Change cash", "Cash total", "Card", "Change cash to"];
  notes.columns = [26, ...NOTES.map(() => 12), 13, 13, 15, 15, 22].map((width) => ({ width }));
  titleBlock(notes, ["Notes and coins declared", `Business date: ${formatDate(date)}`], noteLabels.length);
  headerRow(notes, noteLabels);
  rows
    .filter((r) => r.declaration)
    .forEach((r, i) => {
      const d = r.declaration!;
      const row = notes.addRow([
        r.fullName,
        ...NOTES.map((n) => d.counts[n] ?? 0),
        rs(d.counts[COINS] ?? 0),
        rs(d.change),
        rs(d.cash),
        rs(d.card),
        d.change > 0 ? (r.changeTo ?? "") : "",
      ]);
      const moneyCols = [NOTES.length + 2, NOTES.length + 3, NOTES.length + 4, NOTES.length + 5];
      styleDataRow(row, i % 2 === 1, [...NOTES.map((_, k) => k + 2), ...moneyCols]);
      for (const c of moneyCols) row.getCell(c).numFmt = MONEY;
    });

  return Buffer.from(await wb.xlsx.writeBuffer());
}

export const cashFileName = (date: string) => `Cash-Card_${formatDate(date)}.xlsx`;
