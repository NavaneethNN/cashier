import JSZip from "jszip";
import { VISTA_PRODUCTS, vistaKey } from "./vista-products";
import { STOCK_SHEET_TEMPLATE_BASE64 } from "./stock-sheet-template";

/**
 * Writes the Stock Closing Sheet in the expected format, from the blank template
 * (stock-sheet-template.ts), so its layout, styles, merges and formulas are exactly
 * those of the sample sheet.
 *
 * Columns (rows 4–46, one per product, in Sl. No order):
 *   D Opening Stock, E Received, F Complimentary, G Wastage, I Sales,
 *   J Vista Closing (all from Vista), K Physical Closing (the staff counts),
 *   N Remarks; H Total and L Variance are the sheet's own formulas:
 *     H = D + E        (written as the template's formula; blank when D:G and I are empty)
 *     L = K − J        (blank until a physical closing is entered)
 * Each formula's value is also written (as Excel would calculate it), so the sheet
 * reads correctly in viewers that do not recalculate; Excel recalculates on open.
 */

export type StockSheetRow = {
  name: string;
  opening: number | null;
  received: number | null;
  sales: number | null;
  wastage: number | null;
  vistaClosing: number | null;
  physical: number | null;
  remark?: string | null;
};

export const FIRST_ROW = 4;
export const LAST_ROW = FIRST_ROW + VISTA_PRODUCTS.length - 1;
const TEMPLATE_SHEET = "Lobby";

const escapeXml = (s: string) =>
  s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
// Characters not allowed in XML 1.0 text.
const cleanText = (s: string) => s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, "");

const M = 1000;
const milli = (n: number) => Math.round(n * M);
export const numberText = (n: number) => {
  if (!Number.isFinite(n)) throw new Error(`Cannot write the quantity ${n}`);
  const s = String(milli(n) / M);
  if (!/^-?\d+(\.\d+)?$/.test(s)) throw new Error(`Cannot write the quantity ${s}`);
  return s;
};

type Content =
  | { kind: "empty" }
  | { kind: "number"; value: number }
  | { kind: "text"; value: string }
  | { kind: "formula"; formula: string; value: number | "" };

function findCell(xml: string, ref: string) {
  const re = new RegExp(`<c r="${ref}"([^>]*?)(/>|>([\\s\\S]*?)</c>)`);
  const m = re.exec(xml);
  if (!m) throw new Error(`Template cell ${ref} is missing`);
  return { start: m.index, end: m.index + m[0].length, attrs: m[1], inner: m[3] ?? "" };
}

/** Replaces a cell's content, keeping its reference and style. */
function setCell(xml: string, ref: string, content: Content): string {
  const cell = findCell(xml, ref);
  const s = /\ss="(\d+)"/.exec(cell.attrs);
  const style = s ? ` s="${s[1]}"` : "";
  let out: string;
  switch (content.kind) {
    case "empty":
      out = `<c r="${ref}"${style}/>`;
      break;
    case "number":
      out = `<c r="${ref}"${style}><v>${numberText(content.value)}</v></c>`;
      break;
    case "text":
      out = `<c r="${ref}"${style} t="inlineStr"><is><t xml:space="preserve">${escapeXml(cleanText(content.value))}</t></is></c>`;
      break;
    case "formula":
      out =
        content.value === ""
          ? `<c r="${ref}"${style} t="str"><f>${content.formula}</f><v></v></c>`
          : `<c r="${ref}"${style}><f>${content.formula}</f><v>${numberText(content.value)}</v></c>`;
      break;
  }
  return xml.slice(0, cell.start) + out + xml.slice(cell.end);
}

const formulaOf = (xml: string, ref: string) => {
  const f = /<f>([\s\S]*?)<\/f>/.exec(findCell(xml, ref).inner);
  if (!f) throw new Error(`Template cell ${ref} has no formula`);
  return f[1];
};

const textOf = (xml: string, ref: string) => {
  const t = /<t[^>]*>([\s\S]*?)<\/t>/.exec(findCell(xml, ref).inner);
  return t ? t[1].replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"') : "";
};

const num = (n: number | null): Content => (n === null ? { kind: "empty" } : { kind: "number", value: n });
/** Received and Wastage stay blank when zero, like the sheet. */
const nonZero = (n: number | null): Content => (n === null || n === 0 ? { kind: "empty" } : { kind: "number", value: n });

export const ddmmyyyy = (iso: string) => iso.split("-").reverse().join("-");

/** Sheet (tab) names: no []:*?/\ and at most 31 characters. */
const safeSheetName = (s: string) => s.replace(/[[\]:*?/\\]/g, " ").trim().slice(0, 31) || "Sheet1";

export async function buildStockSheet(opts: {
  /** Worksheet tab name, e.g. "Lobby". */
  sheetName: string;
  /** Location in the title, e.g. "LOBBY". */
  location: string;
  /** Business date, YYYY-MM-DD. */
  date: string;
  /** The SHIFT cell (C1), e.g. "Morning"; blank when omitted. */
  shift?: string;
  staffNames: string[];
  /** One row per sheet product, in Sl. No order (VISTA_PRODUCTS). */
  rows: StockSheetRow[];
}): Promise<Buffer> {
  if (opts.rows.length !== VISTA_PRODUCTS.length)
    throw new Error(`Expected ${VISTA_PRODUCTS.length} rows, got ${opts.rows.length}`);

  const zip = await JSZip.loadAsync(Buffer.from(STOCK_SHEET_TEMPLATE_BASE64, "base64"));
  const path = "xl/worksheets/sheet1.xml";
  let xml = await zip.file(path)!.async("string");

  xml = setCell(xml, "C1", opts.shift ? { kind: "text", value: opts.shift } : { kind: "empty" });
  xml = setCell(xml, "G1", { kind: "text", value: ddmmyyyy(opts.date) });
  xml = setCell(xml, "K1", opts.staffNames.length ? { kind: "text", value: opts.staffNames.join(", ") } : { kind: "empty" });
  xml = setCell(xml, "A2", { kind: "text", value: `Stock Closing Sheet - ${opts.location}` });

  opts.rows.forEach((row, i) => {
    const r = FIRST_ROW + i;
    const templateName = textOf(xml, `C${r}`);
    if (vistaKey(templateName) !== vistaKey(row.name) || row.name !== VISTA_PRODUCTS[i])
      throw new Error(`Row ${r}: expected ${templateName}, got ${row.name}`);

    const values: [string, Content][] = [
      ["D", num(row.opening)],
      ["E", nonZero(row.received)],
      ["F", { kind: "empty" }],
      ["G", nonZero(row.wastage)],
      ["I", num(row.sales)],
      ["J", num(row.vistaClosing)],
      ["K", num(row.physical)],
      ["M", { kind: "empty" }],
      ["N", row.remark ? { kind: "text", value: row.remark } : { kind: "empty" }],
    ];
    for (const [col, content] of values) xml = setCell(xml, `${col}${r}`, content);

    // Formula values, as the sheet's formulas calculate them.
    const shown = (c: Content) => c.kind === "number";
    const [d, e, f, g, ii] = [values[0][1], values[1][1], values[2][1], values[3][1], values[4][1]];
    const totalBlank = ![d, e, f, g, ii].some(shown);
    const total = totalBlank ? "" : (milli(row.opening ?? 0) + milli(e.kind === "number" ? e.value : 0)) / M;
    xml = setCell(xml, `H${r}`, { kind: "formula", formula: formulaOf(xml, `H${r}`), value: total });
    const variance = row.physical === null ? "" : (milli(row.physical) - milli(row.vistaClosing ?? 0)) / M;
    xml = setCell(xml, `L${r}`, { kind: "formula", formula: formulaOf(xml, `L${r}`), value: variance });
  });
  zip.file(path, xml);

  // Rename the tab (and the print titles that point at it).
  const name = safeSheetName(opts.sheetName);
  if (name !== TEMPLATE_SHEET) {
    const quoted = `'${name.replace(/'/g, "''")}'`;
    let wb = await zip.file("xl/workbook.xml")!.async("string");
    wb = wb
      .replace(`name="${TEMPLATE_SHEET}"`, `name="${escapeXml(name)}"`)
      .replace(`'${TEMPLATE_SHEET}'!`, `${escapeXml(quoted)}!`);
    zip.file("xl/workbook.xml", wb);
    const app = await zip.file("docProps/app.xml")?.async("string");
    if (app) zip.file("docProps/app.xml", app.replace(`>${TEMPLATE_SHEET}<`, `>${escapeXml(name)}<`));
  }

  return zip.generateAsync({
    type: "nodebuffer",
    compression: "DEFLATE",
    compressionOptions: { level: 6 },
    mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
}

export const stockSheetFileName = (title: string, date: string) =>
  `Stock-Closing-Sheet_${title.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "")}_${ddmmyyyy(date)}.xlsx`;
