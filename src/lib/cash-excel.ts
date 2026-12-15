import "server-only";
import ExcelJS from "exceljs";
import { CASH_STATUS_LABEL, COINS, NOTES, noteLabel, type Outcome, outcome, reconcile } from "./cash";
import type { AdminCashRow, CashBoardData } from "./data/cash";
import { formatDate, formatDateTime } from "./dates";
import { BORDER, FONT, headerRow, styleDataRow, titleBlock } from "./excel";
import { mustDeclare } from "./vista-cash";

const MONEY = "#,##,##0.00;[Red]-#,##,##0.00";
/** Paise → rupees for a cell (display only; all maths was done in integer paise). */
const rs = (paise: number | null | undefined) => (paise === null || paise === undefined ? null : paise / 100);

const solid = (argb: string): ExcelJS.Fill => ({ type: "pattern", pattern: "solid", fgColor: { argb } });
/** Shortage red, excess amber, balanced green (as on the Cash & card page); not submitted grey. */
const TONE: Record<Outcome | "missing", { fill: ExcelJS.Fill; strong: ExcelJS.Fill; text: string }> = {
  short: { fill: solid("FFFDE2E2"), strong: solid("FFFCA5A5"), text: "FF991B1B" },
  excess: { fill: solid("FFFEF3C7"), strong: solid("FFFCD34D"), text: "FF92400E" },
  balanced: { fill: solid("FFDCFCE7"), strong: solid("FF86EFAC"), text: "FF166534" },
  missing: { fill: solid("FFF1F5F9"), strong: solid("FFE2E8F0"), text: "FF475569" },
};

/** Columns of the reconciliation sheet (1-based). */
const C = { sno: 1, staff: 2, id: 3, shift: 4, status: 5, cash: 6, vCash: 7, cashDiff: 8, card: 9, vCard: 10, cardDiff: 11, net: 12, result: 13 };
const LABELS = [
  "S.No",
  "Staff",
  "Staff ID",
  "Shift",
  "Status",
  "Declared cash",
  "Vista cash",
  "Cash difference",
  "Declared card",
  "Vista card",
  "Card difference",
  "Net",
  "Result",
];
const MONEY_COLS = [C.cash, C.vCash, C.cashDiff, C.card, C.vCard, C.cardDiff, C.net];

function resultOf(r: AdminCashRow) {
  const d = r.declaration;
  const vc = r.recon?.expectedCash ?? null;
  const vk = r.recon?.expectedCard ?? null;
  return d && vc !== null && vk !== null ? reconcile(d, { cash: vc, card: vk }) : null;
}

/**
 * A day's cash & card reconciliation, for the same people as the Cash & card
 * page: once the Vista report is in, only the staff in it (then anyone who
 * declared anyway, apart). Differences are coloured: shortage red, excess
 * amber, balanced green; not submitted grey. A second sheet has each person's
 * notes and coins.
 */
export async function buildCashWorkbook(date: string, board: CashBoardData): Promise<Buffer> {
  const { report, rows, unmatched } = board;
  const wb = new ExcelJS.Workbook();
  wb.creator = "KG Cinemas Stock Management System";
  wb.created = new Date();

  const ws = wb.addWorksheet("Reconciliation", {
    pageSetup: { paperSize: 9, orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
  });
  ws.columns = [6, 24, 10, 11, 20, 14, 14, 15, 14, 14, 15, 15, 52].map((width) => ({ width }));
  titleBlock(
    ws,
    [
      "KG Cinemas — Cash & Card Reconciliation",
      `Business date: ${formatDate(date)}`,
      report
        ? `Vista report: ${report.period} (${report.fileName}) · ${mustDeclare(report.lines).size} staff took cash or card`
        : "Vista report: not uploaded yet — listing the staff who declared",
      `Generated ${formatDateTime(new Date())} (IST)`,
    ],
    LABELS.length,
  );

  // Day summary and colour key.
  const main = report ? rows.filter((r) => r.vista) : rows;
  const extra = report ? rows.filter((r) => !r.vista) : [];
  const results = rows.map(resultOf);
  const sum = (f: (r: AdminCashRow, i: number) => number) => rows.reduce((s, r, i) => s + f(r, i), 0);
  const declaredCash = sum((r) => r.declaration?.cash ?? 0);
  const declaredCard = sum((r) => r.declaration?.card ?? 0);
  const vistaCash = sum((r) => r.recon?.expectedCash ?? 0);
  const vistaCard = sum((r) => r.recon?.expectedCard ?? 0);
  const net = sum((_, i) => results[i]?.overall ?? 0);
  const count = (o: Outcome) => results.filter((x) => x && outcome(x.overall) === o).length;
  const summary: [string, number | string, Outcome | "missing" | null][] = [
    ["Declared (cash + card)", rs(declaredCash + declaredCard)!, null],
    ["Vista (cash + card)", rs(vistaCash + vistaCard)!, null],
    ["Net difference", rs(net)!, results.some(Boolean) ? outcome(net) : null],
    ["Short", count("short"), "short"],
    ["Excess", count("excess"), "excess"],
    ["Balanced", count("balanced"), "balanced"],
    ["Not submitted", main.filter((r) => !r.declaration).length, "missing"],
  ];
  for (const [label, value, tone] of summary) {
    const row = ws.addRow(["", label, "", value]);
    ws.mergeCells(row.number, C.staff, row.number, C.id);
    const l = row.getCell(C.staff);
    const v = row.getCell(C.shift);
    l.font = { name: FONT, size: 11, bold: true };
    v.font = { name: FONT, size: 11, bold: true, color: tone ? { argb: TONE[tone].text } : undefined };
    if (tone) v.fill = TONE[tone].fill;
    if (label.includes("(") || label === "Net difference") v.numFmt = MONEY;
    v.alignment = { horizontal: "right" };
    for (const c of [l, v]) c.border = BORDER;
  }
  ws.addRow([]);

  const head = headerRow(ws, LABELS);
  ws.views = [{ state: "frozen", ySplit: head, xSplit: 2 }];
  ws.autoFilter = { from: { row: head, column: 1 }, to: { row: head, column: LABELS.length } };

  let n = 0;
  const addPerson = (r: AdminCashRow) => {
    const d = r.declaration;
    const res = resultOf(r);
    const row = ws.addRow([
      ++n,
      r.fullName,
      r.username,
      r.shift ? r.shift.name : r.weekOff ? "Week off" : "—",
      d ? CASH_STATUS_LABEL[d.status] : "Not submitted",
      rs(d?.cash),
      rs(r.recon?.expectedCash),
      rs(res?.cashDiff),
      rs(d?.card),
      rs(r.recon?.expectedCard),
      rs(res?.cardDiff),
      rs(res?.overall),
      !d ? "Not submitted" : res ? res.summary : "Vista figures not entered",
    ]);
    styleDataRow(row, false, MONEY_COLS);
    for (const c of MONEY_COLS) row.getCell(c).numFmt = MONEY;
    if (!d) {
      for (const c of [C.status, C.result]) {
        row.getCell(c).fill = TONE.missing.fill;
        row.getCell(c).font = { name: FONT, size: 11, italic: true, color: { argb: TONE.missing.text } };
      }
      return;
    }
    if (!res) return;
    const paint = (col: number, diff: number, strong = false) => {
      const t = TONE[outcome(diff)];
      const cell = row.getCell(col);
      cell.fill = strong ? t.strong : t.fill;
      cell.font = { name: FONT, size: 11, bold: true, color: { argb: t.text } };
    };
    paint(C.cashDiff, res.cashDiff);
    paint(C.cardDiff, res.cardDiff);
    paint(C.net, res.overall, true);
    const t = TONE[outcome(res.overall)];
    row.getCell(C.result).fill = t.fill;
    row.getCell(C.result).font = { name: FONT, size: 11, color: { argb: t.text } };
  };
  main.forEach(addPerson);

  if (extra.length) {
    const sep = ws.addRow(["Declared, but not in the Vista report (took no cash or card in Vista)"]);
    ws.mergeCells(sep.number, 1, sep.number, LABELS.length);
    sep.getCell(1).font = { name: FONT, size: 11, bold: true, italic: true, color: { argb: "FF475569" } };
    sep.getCell(1).fill = TONE.missing.fill;
    sep.getCell(1).border = BORDER;
    extra.forEach(addPerson);
  }

  const total = ws.addRow([
    "",
    "Total",
    "",
    "",
    "",
    rs(declaredCash),
    rs(vistaCash),
    "",
    rs(declaredCard),
    rs(vistaCard),
    "",
    rs(net),
    "Net: everyone with a declaration and both Vista figures.",
  ]);
  total.eachCell({ includeEmpty: true }, (cell, col) => {
    cell.font = { name: FONT, size: 11, bold: true };
    cell.border = { ...BORDER, top: { style: "medium", color: { argb: "FF1F1D2B" } } };
    if (MONEY_COLS.includes(col)) cell.numFmt = MONEY;
  });
  if (results.some(Boolean)) {
    const t = TONE[outcome(net)];
    total.getCell(C.net).fill = t.strong;
    total.getCell(C.net).font = { name: FONT, size: 11, bold: true, color: { argb: t.text } };
  }

  if (unmatched.length) {
    ws.addRow([]);
    const h = ws.addRow(["", "Vista users with no staff account (Staff ID not set)"]);
    h.getCell(C.staff).font = { name: FONT, size: 11, bold: true, color: { argb: TONE.excess.text } };
    for (const l of unmatched) {
      const row = ws.addRow(["", l.vistaName, l.vistaId, "", "", "", rs(l.cash), "", "", rs(l.card)]);
      styleDataRow(row, false, MONEY_COLS);
      for (const c of [C.vCash, C.vCard]) row.getCell(c).numFmt = MONEY;
    }
  }

  // Notes and coins of everyone listed who declared.
  const notes = wb.addWorksheet("Notes & coins");
  const noteLabels = ["Staff", ...NOTES.map((d) => `${noteLabel(d)} (count)`), "Coins", "Change cash", "Cash total", "Card", "Change cash to"];
  notes.columns = [26, ...NOTES.map(() => 12), 13, 13, 15, 15, 22].map((width) => ({ width }));
  titleBlock(notes, ["Notes and coins declared", `Business date: ${formatDate(date)}`], noteLabels.length);
  const notesHead = headerRow(notes, noteLabels);
  notes.views = [{ state: "frozen", ySplit: notesHead, xSplit: 1 }];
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
