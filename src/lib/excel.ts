import "server-only";
import ExcelJS from "exceljs";
import type { SectionInfo } from "./data/sections";
import type { Entry } from "./data/stock";
import { eachDay, formatDate, formatDateTime } from "./dates";

/**
 * Closing-stock workbook: one worksheet per section, in canonical order.
 *  - Single date: title block + S.No | Product Name | Closing Balance | Unit
 *  - Date range:  Business Date | S.No | Product Name | Closing Balance | Unit
 * Only closing balances are exported (no opening, no reduction), in the
 * admin-defined order snapshotted when the count was taken.
 */
const FONT = "Calibri";
const HEADER_FILL: ExcelJS.Fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1F1D2B" } };
const BAND_FILL: ExcelJS.Fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF7F5EF" } };
const BORDER: Partial<ExcelJS.Borders> = {
  top: { style: "thin", color: { argb: "FFD4D4D8" } },
  bottom: { style: "thin", color: { argb: "FFD4D4D8" } },
  left: { style: "thin", color: { argb: "FFD4D4D8" } },
  right: { style: "thin", color: { argb: "FFD4D4D8" } },
};

function sheetName(name: string, used: Set<string>): string {
  const base = name.replace(/[\\/*?:[\]]/g, " ").trim().slice(0, 31) || "Section";
  let candidate = base;
  for (let i = 2; used.has(candidate.toLowerCase()); i++) candidate = `${base.slice(0, 28)} ${i}`;
  used.add(candidate.toLowerCase());
  return candidate;
}

function titleBlock(ws: ExcelJS.Worksheet, lines: string[], width: number) {
  lines.forEach((text, i) => {
    const row = ws.addRow([text]);
    ws.mergeCells(row.number, 1, row.number, width);
    row.font = { name: FONT, size: i === 0 ? 15 : 11, bold: i === 0, color: { argb: i === 0 ? "FF111111" : "FF444444" } };
    row.height = i === 0 ? 24 : 18;
  });
  ws.addRow([]);
}

function headerRow(ws: ExcelJS.Worksheet, labels: string[]) {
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

function styleDataRow(row: ExcelJS.Row, banded: boolean, numericCols: number[]) {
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
}): Promise<Buffer> {
  const { from, to, sections, entries } = opts;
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
    const sectionEntries = new Map(
      entries.filter((e) => e.sectionId === section.id && e.status === "COMPLETED").map((e) => [e.businessDate, e]),
    );

    if (single) {
      ws.columns = [{ width: 8 }, { width: 42 }, { width: 18 }, { width: 14 }];
      const entry = sectionEntries.get(from);
      titleBlock(
        ws,
        [
          "KG Cinemas — Closing Stock Report",
          `Section: ${section.name}`,
          `Business date: ${formatDate(from)}`,
          entry
            ? `Closing counted by: ${entry.closingStaffName} · submitted ${formatDateTime(entry.closingSubmittedAt)} · ${
                entry.closedAt ? `closed by admin ${formatDateTime(entry.closedAt)}` : "NOT closed yet (staff may still edit)"
              }`
            : "Status: closing count NOT submitted",
          generated,
        ],
        4,
      );
      const header = headerRow(ws, ["S.No", "Product Name", "Closing Balance", "Unit"]);
      if (entry) {
        entry.items.forEach((item, i) => {
          const row = ws.addRow([i + 1, item.productName, item.closing ?? 0, item.unit]);
          styleDataRow(row, i % 2 === 1, [1, 3]);
        });
      } else {
        noteRow(ws, ["No closing count was submitted for this section on this date."], 1, 4);
      }
      ws.views = [{ state: "frozen", ySplit: header, xSplit: 0 }];
    } else {
      ws.columns = [{ width: 15 }, { width: 8 }, { width: 42 }, { width: 18 }, { width: 14 }];
      titleBlock(
        ws,
        ["KG Cinemas — Closing Stock Report", `Section: ${section.name}`, `Period: ${formatDate(from)} to ${formatDate(to)}`, generated],
        5,
      );
      const header = headerRow(ws, ["Business Date", "S.No", "Product Name", "Closing Balance", "Unit"]);
      let band = false;
      for (const date of eachDay(from, to)) {
        const entry = sectionEntries.get(date);
        band = !band;
        if (!entry) {
          const row = noteRow(ws, [excelDate(date), "No closing count submitted"], 2, 5);
          row.getCell(1).numFmt = "dd-mm-yyyy";
          row.getCell(1).font = { name: FONT, size: 11 };
          continue;
        }
        entry.items.forEach((item, i) => {
          const row = ws.addRow([excelDate(date), i + 1, item.productName, item.closing ?? 0, item.unit]);
          row.getCell(1).numFmt = "dd-mm-yyyy";
          styleDataRow(row, band, [2, 4]);
        });
      }
      ws.autoFilter = { from: { row: header, column: 1 }, to: { row: header, column: 5 } };
      ws.views = [{ state: "frozen", ySplit: header, xSplit: 0 }];
    }
  }

  return Buffer.from(await wb.xlsx.writeBuffer());
}

export function exportFileName(from: string, to: string, section?: SectionInfo): string {
  const period = from === to ? formatDate(from) : `${formatDate(from)}_to_${formatDate(to)}`;
  const scope = section ? section.name.replace(/[^A-Za-z0-9-]+/g, "-") : "All-Sections";
  return `KG-Cinemas_Closing-Stock_${period}_${scope}.xlsx`;
}
