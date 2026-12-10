import ExcelJS from "exceljs";
import type { OverallRow, OverallSummary } from "./vista-overall";

/** The overall closing workbook (Gold + Lobby + Lounge). The Stock Closing Sheets are in stock-sheet.ts. */

const FONT = "Arial";
const thin: ExcelJS.Border = { style: "thin", color: { argb: "FF000000" } };
const medium: ExcelJS.Border = { style: "medium", color: { argb: "FF000000" } };
const box: Partial<ExcelJS.Borders> = { top: thin, bottom: thin, left: thin, right: thin };

const STATUS_FILL: Record<string, string> = {
  Shortage: "FFFDE2E2",
  Excess: "FFFEF3C7",
  OK: "FFDCFCE7",
  "Not counted": "FFF1F5F9",
};

/**
 * The overall closing workbook: Gold + Lobby + Lounge against the uploaded Vista
 * sheets, with each product's shortage or excess. Values only (computed exactly).
 */
export async function buildOverallWorkbook(opts: {
  date: string;
  rows: OverallRow[];
  summary: OverallSummary;
  sources: string[];
}): Promise<Buffer> {
  const { date, rows, summary } = opts;
  const wb = new ExcelJS.Workbook();
  wb.creator = "KG Cinemas Stock Management System";
  wb.created = new Date();
  wb.calcProperties.fullCalcOnLoad = true;
  const ws = wb.addWorksheet("Overall Closing", {
    pageSetup: { paperSize: 9, orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
  });
  const headings = [
    "Sl. No",
    "Item Description",
    "Vista Closing Gold",
    "Vista Closing Lobby + Lounge",
    "Vista Closing Total",
    "Physical Gold",
    "Physical Lobby",
    "Physical Lounge",
    "Physical Total",
    "Gold Difference",
    "Lobby + Lounge Difference",
    "Overall Difference",
    "Status",
    "Remarks",
  ];
  ws.columns = headings.map((h, i) => ({ width: i === 0 ? 7 : i === 1 ? 30 : i === 13 ? 48 : i === 12 ? 13 : 12 }));

  const lines: [string, boolean][] = [
    [`Overall Closing — ${date.split("-").reverse().join("-")}`, true],
    ["Gold + Lobby + Lounge. Difference = Physical − Vista Closing: negative is a shortage, positive an excess.", false],
    [
      `Shortage: ${summary.shortage} product${summary.shortage === 1 ? "" : "s"} (${summary.shortageQty} units) · Excess: ${summary.excess} (${summary.excessQty} units) · OK: ${summary.ok} · Not counted: ${summary.notCounted} · Shortages covered by another location: ${summary.covered}`,
      false,
    ],
    [`Vista reports: ${opts.sources.join(" · ")}`, false],
  ];
  for (const [text, bold] of lines) {
    const row = ws.addRow([text]);
    ws.mergeCells(row.number, 1, row.number, headings.length);
    row.getCell(1).font = { name: FONT, size: bold ? 14 : 10, bold };
  }
  ws.addRow([]);
  const head = ws.addRow(headings);
  head.height = 32;
  head.eachCell((cell) => {
    cell.font = { name: FONT, size: 10, bold: true };
    cell.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
    cell.border = { ...box, bottom: medium };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE0F2FE" } };
  });

  for (const r of rows) {
    const n = ws.rowCount + 1;
    // Totals and differences are formulas (with their values), so the sheet stays
    // correct if a figure is changed in Excel. A blank cell is "not counted".
    const f = (formula: string, result: number | null) => ({ formula, result: result ?? "" });
    const row = ws.addRow([
      r.slNo,
      r.name,
      r.vistaGold,
      r.vistaLobbyLounge,
      f(`IF(COUNT(C${n}:D${n})=0,"",SUM(C${n}:D${n}))`, r.vistaTotal),
      r.physicalGold,
      r.physicalLobby,
      r.physicalLounge,
      f(`IF(COUNT(F${n}:H${n})=0,"",SUM(F${n}:H${n}))`, r.physicalTotal),
      f(`IF(F${n}="","",F${n}-N(C${n}))`, r.diffGold),
      f(`IF(COUNT(G${n}:H${n})=0,"",SUM(G${n}:H${n})-N(D${n}))`, r.diffLobbyLounge),
      f(`IF(I${n}="","",I${n}-N(E${n}))`, r.difference),
      r.status === "Not stocked" ? "—" : r.status,
      r.remarks || null,
    ]);
    if (row.number !== n) throw new Error("Overall row out of place");
    row.eachCell({ includeEmpty: true }, (cell, col) => {
      cell.font = { name: FONT, size: 10, bold: col === 12 || col === 13 };
      cell.border = box;
      cell.alignment = { vertical: "middle", horizontal: col === 2 || col === 14 ? "left" : col === 13 ? "center" : "right", wrapText: col === 14 };
    });
    const fill = STATUS_FILL[r.status];
    if (fill) row.getCell(13).fill = { type: "pattern", pattern: "solid", fgColor: { argb: fill } };
    if (r.difference !== null && r.difference < 0) row.getCell(12).font = { name: FONT, size: 10, bold: true, color: { argb: "FFB91C1C" } };
  }
  ws.views = [{ state: "frozen", ySplit: head.number, xSplit: 2 }];
  ws.autoFilter = { from: { row: head.number, column: 1 }, to: { row: head.number, column: headings.length } };
  return Buffer.from(await wb.xlsx.writeBuffer());
}
