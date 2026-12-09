import ExcelJS from "exceljs";
import { VISTA_GROUPS } from "./vista-products";
import type { OverallRow, OverallSummary } from "./vista-overall";
import type { FilledVistaSheet } from "./vista-sheet";

/**
 * Writes filled Vista "Stock Closing Sheet"s as an .xlsx, one worksheet per sheet,
 * laid out like the Vista sheet: SHIFT / DATE / NAME, the title, the 12 column headings
 * and the 43 products under their groups. Only DATE, NAME and Physical Closing are
 * filled; every other cell is left empty for the Vista figures.
 */

export const VISTA_COLUMNS = [
  "Opening Stock",
  "Received",
  "Complimentary",
  "Wastage",
  "Total",
  "Sales",
  "Vista Closing",
  "Physical Closing",
  "Variance",
  "Return to Store",
  "Remarks",
] as const;

/** Layout: A = group, B = Sl. No, C = Item Description, D… = VISTA_COLUMNS. */
const FIRST_VALUE_COL = 4;
export const PHYSICAL_CLOSING_COL =
  FIRST_VALUE_COL + VISTA_COLUMNS.indexOf("Physical Closing");
const LAST_COL = FIRST_VALUE_COL + VISTA_COLUMNS.length - 1;
export const HEADER_ROW = 3;
export const FIRST_ITEM_ROW = 4;

const FONT = "Arial";
const thin: ExcelJS.Border = { style: "thin", color: { argb: "FF000000" } };
const medium: ExcelJS.Border = { style: "medium", color: { argb: "FF000000" } };
const box: Partial<ExcelJS.Borders> = {
  top: thin,
  bottom: thin,
  left: thin,
  right: thin,
};

const excelDate = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
};

function addSheet(wb: ExcelJS.Workbook, sheet: FilledVistaSheet) {
  const ws = wb.addWorksheet(sheet.title, {
    pageSetup: {
      paperSize: 9,
      orientation: "landscape",
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
    },
  });
  ws.columns = [
    { width: 5 },
    { width: 6 },
    { width: 30 },
    ...VISTA_COLUMNS.map((c) => ({ width: c === "Remarks" ? 18 : 12 })),
  ];

  // Row 1: SHIFT | (blank) | DATE | date | NAME | closing staff
  const r1 = ws.getRow(1);
  r1.height = 20;
  ws.mergeCells(1, 1, 1, 2);
  ws.getCell(1, 1).value = "SHIFT";
  ws.mergeCells(1, 3, 1, 6);
  ws.getCell(1, 7).value = "DATE";
  ws.mergeCells(1, 8, 1, 9);
  ws.getCell(1, 8).value = excelDate(sheet.date);
  ws.getCell(1, 8).numFmt = "dd-mm-yyyy";
  ws.getCell(1, 10).value = "NAME";
  ws.mergeCells(1, 11, 1, LAST_COL);
  ws.getCell(1, 11).value = sheet.staffNames.join(", ") || null;
  for (let c = 1; c <= LAST_COL; c++) {
    const cell = ws.getCell(1, c);
    cell.border = box;
    cell.font = { name: FONT, size: 10, bold: c === 1 || c === 7 || c === 10 };
    cell.alignment = {
      vertical: "middle",
      horizontal: c === 8 ? "center" : "left",
    };
  }

  // Row 2: title
  ws.mergeCells(2, 1, 2, LAST_COL);
  const title = ws.getCell(2, 1);
  title.value = "Stock Closing Sheet";
  title.font = { name: "Times New Roman", size: 14, bold: true };
  title.alignment = { horizontal: "center", vertical: "middle" };
  title.border = box;
  ws.getRow(2).height = 22;

  // Row 3: column headings
  ws.mergeCells(HEADER_ROW, 1, HEADER_ROW, 2);
  ws.getCell(HEADER_ROW, 1).value = "Sl. No";
  ws.getCell(HEADER_ROW, 3).value = "Item Description";
  VISTA_COLUMNS.forEach(
    (label, i) => (ws.getCell(HEADER_ROW, FIRST_VALUE_COL + i).value = label),
  );
  ws.getRow(HEADER_ROW).height = 30;
  for (let c = 1; c <= LAST_COL; c++) {
    const cell = ws.getCell(HEADER_ROW, c);
    cell.font = { name: FONT, size: 10, bold: true };
    cell.alignment = {
      horizontal: "center",
      vertical: "middle",
      wrapText: true,
    };
    cell.border = { ...box, bottom: medium };
  }

  // Products, grouped like the sheet.
  let rowNo = FIRST_ITEM_ROW;
  let index = 0;
  for (const group of VISTA_GROUPS) {
    const first = rowNo;
    for (let g = 0; g < group.products.length; g++, rowNo++, index++) {
      const item = sheet.rows[index];
      if (item.name !== group.products[g])
        throw new Error(`Vista row ${index + 1} out of order`);
      const row = ws.getRow(rowNo);
      row.height = 18;
      row.getCell(2).value = item.slNo;
      row.getCell(3).value = item.name;
      row.getCell(PHYSICAL_CLOSING_COL).value = item.physicalClosing;
      const last = g === group.products.length - 1;
      for (let c = 2; c <= LAST_COL; c++) {
        const cell = row.getCell(c);
        cell.font = { name: FONT, size: 10 };
        cell.border = last ? { ...box, bottom: medium } : box;
        cell.alignment = {
          vertical: "middle",
          horizontal: c === 2 || c === 3 ? "center" : "right",
        };
      }
    }
    ws.mergeCells(first, 1, rowNo - 1, 1);
    const label = ws.getCell(first, 1);
    label.value = group.title;
    label.font = { name: "Times New Roman", size: 10, bold: true };
    label.alignment = {
      horizontal: "center",
      vertical: "middle",
      textRotation: 90,
    };
    label.border = { ...box, bottom: medium };
  }

  ws.views = [{ state: "frozen", ySplit: HEADER_ROW, xSplit: 0 }];
}

export async function buildVistaWorkbook(
  sheets: FilledVistaSheet[],
): Promise<Buffer> {
  for (const sheet of sheets) {
    if (!sheet.ready)
      throw new Error(
        `${sheet.title}: closing not submitted (${sheet.waitingFor.join(", ")})`,
      );
  }
  const wb = new ExcelJS.Workbook();
  wb.creator = "KG Cinemas Stock Management System";
  wb.created = new Date();
  for (const sheet of sheets) addSheet(wb, sheet);
  return Buffer.from(await wb.xlsx.writeBuffer());
}

export function vistaFileName(
  date: string,
  sheets: FilledVistaSheet[],
): string {
  const [y, m, d] = date.split("-");
  const scope =
    sheets.length === 1
      ? sheets[0].title.replace(/[^A-Za-z0-9]+/g, "-")
      : "All";
  return `Stock-Closing-Sheet_${d}-${m}-${y}_${scope}.xlsx`;
}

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
    [`Vista sheets: ${opts.sources.join(" · ")}`, false],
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
    const row = ws.addRow([
      r.slNo,
      r.name,
      r.vistaGold,
      r.vistaLobbyLounge,
      r.vistaTotal,
      r.physicalGold,
      r.physicalLobby,
      r.physicalLounge,
      r.physicalTotal,
      r.diffGold,
      r.diffLobbyLounge,
      r.difference,
      r.status === "Not stocked" ? "—" : r.status,
      r.remarks || null,
    ]);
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
