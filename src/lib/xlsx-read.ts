import JSZip from "jszip";
import {
  type CellValue,
  type Grid,
  isCompoundFile,
  readXls,
  SpreadsheetError,
} from "./xls-read";

/**
 * Reads the cell values of an uploaded spreadsheet: Excel .xlsx/.xlsm (read here, at
 * the XML level) or the older .xls (see xls-read). Values only, no formatting:
 * text as text, numbers as numbers, a formula as its last calculated value.
 */

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
export function decodeXml(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_, e: string) =>
    e[0] === "#"
      ? String.fromCodePoint(
          e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10),
        )
      : ENTITIES[e.toLowerCase()],
  );
}

const attr = (attrs: string, name: string): string | undefined => {
  const m = new RegExp(`(?:^|\\s)${name}\\s*=\\s*("([^"]*)"|'([^']*)')`).exec(attrs);
  return m ? decodeXml(m[2] ?? m[3]) : undefined;
};

function colNumber(letters: string): number {
  let n = 0;
  for (const ch of letters.toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n;
}

/** Text of <t> runs, skipping phonetic runs (<rPh>). */
function textOf(inner: string, p: string): string {
  const plain = inner.replace(new RegExp(`<${p}rPh\\b[\\s\\S]*?</${p}rPh>`, "g"), "");
  let text = "";
  const tRe = new RegExp(`<${p}t\\b[^>]*?(?:/>|>([\\s\\S]*?)</${p}t>)`, "g");
  for (let m = tRe.exec(plain); m; m = tRe.exec(plain)) text += decodeXml(m[1] ?? "");
  return text;
}

function sharedStrings(xml: string | undefined): string[] {
  if (!xml) return [];
  const p = /<(\w+:)?sst\b/.exec(xml)?.[1] ?? "";
  const out: string[] = [];
  const re = new RegExp(`<${p}si\\b[^>]*?(?:/>|>([\\s\\S]*?)</${p}si>)`, "g");
  for (let m = re.exec(xml); m; m = re.exec(xml)) out.push(textOf(m[1] ?? "", p));
  return out;
}

const MAX_ROWS = 65536;
const MAX_COLS = 256;

function sheetGrid(name: string, xml: string, shared: string[]): Grid {
  const p = /<(\w+:)?sheetData\b/.exec(xml)?.[1] ?? "";
  const rows: CellValue[][] = [];
  const rowRe = new RegExp(`<${p}row\\b([^>]*?)(?:/>|>([\\s\\S]*?)</${p}row>)`, "g");
  let lastRow = 0;
  for (let m = rowRe.exec(xml); m; m = rowRe.exec(xml)) {
    const r = attr(m[1], "r");
    const rowNum = r ? Number(r) : lastRow + 1;
    lastRow = rowNum;
    if (!m[2] || rowNum > MAX_ROWS) continue;
    const cellRe = new RegExp(`<${p}c\\b([^>]*?)(?:/>|>([\\s\\S]*?)</${p}c>)`, "g");
    let lastCol = 0;
    for (let c = cellRe.exec(m[2]); c; c = cellRe.exec(m[2])) {
      const ref = attr(c[1], "r");
      const col = ref ? colNumber(/^\$?([A-Z]+)/i.exec(ref)?.[1] ?? "A") : lastCol + 1;
      lastCol = col;
      if (col > MAX_COLS) continue;
      const inner = c[2] ?? "";
      const t = attr(c[1], "t");
      let value: CellValue = null;
      if (t === "inlineStr") {
        const is = new RegExp(`<${p}is\\b[^>]*>([\\s\\S]*?)</${p}is>`).exec(inner);
        value = is ? textOf(is[1], p) : "";
      } else {
        const v = new RegExp(`<${p}v\\b[^>]*>([\\s\\S]*?)</${p}v>`).exec(inner);
        if (v) {
          const raw = decodeXml(v[1]);
          if (t === "s") value = shared[Number(raw)] ?? "";
          else if (t === "b") value = raw === "1";
          else if (t === "str") value = raw;
          else if (t === "e") value = null;
          else {
            const n = Number(raw);
            value = raw.trim() !== "" && Number.isFinite(n) ? n : raw;
          }
        }
      }
      while (rows.length < rowNum) rows.push([]);
      const row = rows[rowNum - 1];
      while (row.length < col - 1) row.push(null);
      row[col - 1] = value;
    }
  }
  return { name, rows };
}

export async function readXlsx(file: Uint8Array): Promise<Grid[]> {
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(file);
  } catch {
    throw new SpreadsheetError("This file is not an Excel workbook (.xls or .xlsx).");
  }
  const workbook = await zip.file("xl/workbook.xml")?.async("string");
  const rels = await zip.file("xl/_rels/workbook.xml.rels")?.async("string");
  if (!workbook || !rels) throw new SpreadsheetError("This file is not an Excel workbook (.xls or .xlsx).");
  const targets = new Map<string, string>();
  for (const m of rels.matchAll(/<(?:\w+:)?Relationship\b([^>]*)\/?>/g)) {
    const id = attr(m[1], "Id");
    const target = attr(m[1], "Target");
    if (id && target)
      targets.set(id, target.startsWith("/") ? target.slice(1) : `xl/${target}`.replace(/\/\.\//g, "/"));
  }
  const shared = sharedStrings(await zip.file("xl/sharedStrings.xml")?.async("string"));
  const grids: Grid[] = [];
  for (const m of workbook.matchAll(/<(?:\w+:)?sheet\b([^>]*?)\/?>/g)) {
    const name = attr(m[1], "name") ?? `Sheet${grids.length + 1}`;
    const id = /\b\w+:id\s*=\s*"([^"]+)"/.exec(m[1])?.[1];
    const path = id ? targets.get(id) : undefined;
    const xml = path ? await zip.file(path)?.async("string") : undefined;
    if (xml) grids.push(sheetGrid(name, xml, shared));
  }
  if (grids.length === 0) throw new SpreadsheetError("The workbook has no worksheets.");
  return grids;
}

/** Reads an .xls or .xlsx/.xlsm file, recognised by its content (not its name). */
export async function readSpreadsheet(file: Uint8Array): Promise<Grid[]> {
  if (isCompoundFile(file)) return readXls(file);
  if (file[0] === 0x50 && file[1] === 0x4b) return readXlsx(file);
  throw new SpreadsheetError(
    "This file is not an Excel workbook. Upload the report exported from Vista (.xls or .xlsx).",
  );
}

export { SpreadsheetError, type Grid, type CellValue };
