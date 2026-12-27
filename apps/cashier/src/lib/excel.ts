import "server-only";
import ExcelJS from "exceljs";
import { COUNT_SHIFTS, type CountShift, SHIFT_LABEL } from "./count-shift";
import type { SectionInfo } from "./data/sections";
import type { Entry } from "./data/stock";
import { eachDay, formatDate, formatDateTime } from "@kg/core/dates";

/**
 * Closing-stock workbook: one worksheet per section, in canonical order.
 *  - Single date: title block + S.No | Product Name | Closing Balance | Unit
 *  - Date range:  Business Date | S.No | Product Name | Closing Balance | Unit
 * Only closing balances are exported (no opening, no reduction), in the
 * admin-defined order snapshotted when the count was taken.
 */
export const FONT = "Calibri";
const HEADER_FILL: ExcelJS.Fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1F1D2B" } };
const BAND_FILL: ExcelJS.Fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF7F5EF" } };
export const BORDER: Partial<ExcelJS.Borders> = {
  top: { style: "thin", color: { argb: "FFD4D4D8" } },
  bottom: { style: "thin", color: { argb: "FFD4D4D8" } },
  left: { style: "thin", color: { argb: "FFD4D4D8" } },
  right: { style: "thin", color: { argb: "FFD4D4D8" } },
};

export function sheetName(name: string, used: Set<string>): string {
  const base = name.replace(/[\\/*?:[\]]/g, " ").trim().slice(0, 31) || "Section";
  let candidate = base;
  for (let i = 2; used.has(candidate.toLowerCase()); i++) candidate = `${base.slice(0, 28)} ${i}`;
  used.add(candidate.toLowerCase());
  return candidate;
}

export function titleBlock(ws: ExcelJS.Worksheet, lines: string[], width: number) {
  lines.forEach((text, i) => {
    const row = ws.addRow([text]);
    ws.mergeCells(row.number, 1, row.number, width);
    row.font = { name: FONT, size: i === 0 ? 15 : 11, bold: i === 0, color: { argb: i === 0 ? "FF111111" : "FF444444" } };
    row.height = i === 0 ? 24 : 18;
  });
  ws.addRow([]);
}

export function headerRow(ws: ExcelJS.Worksheet, labels: string[]) {
  const row = ws.addRow(labels);
  row.height = 22;
  row.eachCell((cell) => {
    cell.font = { name: FONT, size: 11, bold: true, color: { argb: "FFF5C451" } };
    cell.fill = HEADER_FILL;
    cell.border = BORDER;
    cell.alignment = { vertical: "middle" };
  });
  return row.number;
}

export function styleDataRow(row: ExcelJS.Row, banded: boolean, numericCols: number[]) {
  row.eachCell({ includeEmpty: true }, (cell, col) => {
    cell.font = { name: FONT, size: 11 };
    cell.border = BORDER;
    if (banded) cell.fill = BAND_FILL;
    if (numericCols.includes(col)) cell.alignment = { horizontal: "right" };
  });
}

function noteRow(ws: ExcelJS.Worksheet, values: (string | Date | null)[], mergeFrom: number, mergeTo: number) {
  const row = ws.addRow(values);
  ws.mergeCells(row.number, mergeFrom, row.number, mergeTo);
  row.eachCell({ includeEmpty: true }, (cell) => {
    cell.border = BORDER;
    cell.font = { name: FONT, size: 11, italic: true, color: { argb: "FFB45309" } };
  });
  return row;
}

const excelDate = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
};

export async function buildClosingWorkbook(opts: {
  from: string;
  to: string;
  sections: SectionInfo[];
  entries: Entry[];
  /** Staff receipts and rejections (shown next to the closing). */
  movements?: {
    businessDate: string;
    sectionId: string;
    shift: CountShift;
    productId: string;
    productName: string;
    receipt: number | null;
    rejection: number | null;
  }[];
}): Promise<Buffer> {
  const { from, to, sections, entries, movements = [] } = opts;
  const wb = new ExcelJS.Workbook();
  wb.creator = "KG Cinemas Stock Management System";
  wb.created = new Date();
  const used = new Set<string>();
  const single = from === to;
  const generated = `Generated ${formatDateTime(new Date())} (IST)`;

  for (const section of sections) {
    const ws = wb.addWorksheet(sheetName(section.name, used), {
      pageSetup: { paperSize: 9, orientation: "portrait", fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
    });
    // Closed twice a day: the morning shift and the evening shift.
    const entryOf = (date: string, shift: CountShift) =>
      entries.find(
        (e) => e.sectionId === section.id && e.businessDate === date && e.shift === shift && e.status === "COMPLETED",
      );

    ws.columns = [
      { width: 15 },
      { width: 10 },
      { width: 8 },
      { width: 42 },
      { width: 18 },
      { width: 12 },
      { width: 12 },
      { width: 14 },
    ];
    const status = single
      ? COUNT_SHIFTS.map((shift) => {
          const entry = entryOf(from, shift);
          return `${SHIFT_LABEL[shift]}: ${
            entry
              ? `${entry.closingStaffName} · submitted ${formatDateTime(entry.closingSubmittedAt)} · ${
                  entry.closedAt ? `closed by admin ${formatDateTime(entry.closedAt)}` : "NOT closed yet (staff may still edit)"
                }`
              : "closing count NOT submitted"
          }`;
        })
      : [];
    titleBlock(
      ws,
      [
        "KG Cinemas — Closing Stock Report",
        `Section: ${section.name}`,
        single ? `Business date: ${formatDate(from)}` : `Period: ${formatDate(from)} to ${formatDate(to)}`,
        ...status,
        generated,
      ],
      8,
    );
    const header = headerRow(ws, [
      "Business Date",
      "Shift",
      "S.No",
      "Product Name",
      "Closing Balance",
      "Receipt",
      "Rejection",
      "Unit",
    ]);
    let band = false;
    for (const date of eachDay(from, to)) {
      for (const shift of COUNT_SHIFTS) {
        const entry = entryOf(date, shift);
        const shiftName = shift === "MORNING" ? "Morning" : "Evening";
        const moves = new Map(
          movements
            .filter((m) => m.sectionId === section.id && m.businessDate === date && m.shift === shift)
            .map((m) => [m.productId, m]),
        );
        band = !band;
        if (!entry && moves.size === 0) {
          const row = noteRow(ws, [excelDate(date), shiftName, "No closing count submitted"], 3, 8);
          row.getCell(1).numFmt = "dd-mm-yyyy";
          row.getCell(1).font = { name: FONT, size: 11 };
          row.getCell(2).font = { name: FONT, size: 11 };
          continue;
        }
        const lines: [string, number | null, number | null, number | null, string][] = [];
        for (const item of entry?.items ?? []) {
          const m = moves.get(item.productId);
          moves.delete(item.productId);
          lines.push([item.productName, item.closing, m?.receipt ?? null, m?.rejection ?? null, item.unit]);
        }
        // Received or rejected but not in the closing count.
        for (const m of moves.values()) lines.push([m.productName, null, m.receipt, m.rejection, ""]);
        lines.forEach(([name, closing, receipt, rejection, unit], i) => {
          const row = ws.addRow([excelDate(date), shiftName, i + 1, name, closing, receipt, rejection, unit]);
          row.getCell(1).numFmt = "dd-mm-yyyy";
          styleDataRow(row, band, [3, 5, 6, 7]);
        });
      }
    }
    ws.autoFilter = { from: { row: header, column: 1 }, to: { row: header, column: 8 } };
    ws.views = [{ state: "frozen", ySplit: header, xSplit: 0 }];
  }

  return Buffer.from(await wb.xlsx.writeBuffer());
}

export function exportFileName(from: string, to: string, section?: SectionInfo): string {
  const period = from === to ? formatDate(from) : `${formatDate(from)}_to_${formatDate(to)}`;
  const scope = section ? section.name.replace(/[^A-Za-z0-9-]+/g, "-") : "All-Sections";
  return `KG-Cinemas_Closing-Stock_${period}_${scope}.xlsx`;
}
