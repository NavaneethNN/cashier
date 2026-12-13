import JSZip from "jszip";
import { STOCK_SHEET_TEMPLATE_BASE64 } from "./stock-sheet-template";

/**
 * Writes the Stock Closing Sheet in the expected format, from the blank template
 * (stock-sheet-template.ts), so its layout, styles, merges and formulas are exactly
 * those of the sample sheet.
 *
 * The product rows (from row 4) are those of the sheet being written, under their
 * groups: the 43 products of the Gold and Lobby sheets, the Kitchen's own list, or
 * every product on the Overall sheet. Each row is laid out as the template's rows (the
 * first, middle and last row of a group), with its formulas.
 *
 * Columns (one row per product, in Sl. No order):
 *   D Opening Stock, E Received, G Wastage, I Sales, J Vista Closing (from Vista,
 *   or as the admin changed them), F Complimentary and M Return to Store (blank
 *   unless the admin filled them), K Physical Closing (the staff counts, or the
 *   admin's), N Remarks (the sheet's remark and the admin's note); H Total and
 *   L Variance are the sheet's own formulas:
 *     H = D + E        (written as the template's formula; blank when D:G and I are empty)
 *     L = K − J        (blank until a physical closing is entered)
 * Each formula's value is also written (as Excel would calculate it), so the sheet
 * reads correctly in viewers that do not recalculate; Excel recalculates on open.
 */

export type StockSheetRow = {
  name: string;
  /** The product's group on this sheet ("Packing Items"); consecutive rows with one group share its label. */
  group: string;
  opening: number | null;
  received: number | null;
  sales: number | null;
  wastage: number | null;
  vistaClosing: number | null;
  physical: number | null;
  remark?: string | null;
  complimentary?: number | null;
  returnToStore?: number | null;
  /** The admin's note, written into Remarks after the remark. */
  note?: string | null;
};

export const FIRST_ROW = 4;
/** The template's group rows (Bakery Items: 4–9): first, middle and last row of a group. */
const PATTERN_ROWS = { first: 4, middle: 5, last: 9 } as const;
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

const num = (n: number | null): Content => (n === null ? { kind: "empty" } : { kind: "number", value: n });
/** Received and Wastage stay blank when zero, like the sheet. */

/** A template row moved to another row number: its cells and its formulas' relative references. */
function moveRow(rowXml: string, from: number, to: number): string {
  return rowXml
    .replace(new RegExp(`<row r="${from}"`), `<row r="${to}"`)
    .replace(new RegExp(`(\\sr="[A-Z]+)${from}"`, "g"), `$1${to}"`)
    .replace(/<f>([\s\S]*?)<\/f>/g, (_, f: string) => `<f>${f.replace(new RegExp(`(?<![$A-Z])([A-Z])${from}(?!\\d)`, "g"), `$1${to}`)}</f>`);
}

/**
 * The template with one product row per given row, grouped as given (consecutive rows
 * with the same group): the rows, the group labels' merged cells, the used range and
 * the page break after the second group (as on the 43-product sheet).
 */
function layoutRows(xml: string, groups: string[]): string {
  const rowXml = (r: number) => {
    const m = new RegExp(`<row r="${r}"[^>]*>[\\s\\S]*?</row>`).exec(xml);
    if (!m) throw new Error(`Template row ${r} is missing`);
    return m[0];
  };
  const pattern = { first: rowXml(PATTERN_ROWS.first), middle: rowXml(PATTERN_ROWS.middle), last: rowXml(PATTERN_ROWS.last) };
  const spans: { title: string; from: number; to: number }[] = [];
  groups.forEach((title, i) => {
    const r = FIRST_ROW + i;
    const span = spans.at(-1);
    if (span && span.title === title) span.to = r;
    else spans.push({ title, from: r, to: r });
  });
  let rows = "";
  for (const span of spans) {
    for (let r = span.from; r <= span.to; r++) {
      const kind = r === span.from ? "first" : r === span.to ? "last" : "middle";
      rows += moveRow(pattern[kind], PATTERN_ROWS[kind], r);
    }
  }
  const last = FIRST_ROW + groups.length - 1;
  const start = xml.indexOf(`<row r="${FIRST_ROW}"`);
  const end = xml.indexOf("</sheetData>");
  if (start < 0 || end < 0) throw new Error("Template rows are missing");
  let out = xml.slice(0, start) + rows + xml.slice(end);
  out = out.replace(/<dimension ref="A1:N\d+"\/>/, `<dimension ref="A1:N${last}"/>`);
  // Group label merges (column A from row 4) are replaced; the heading merges stay.
  const merges = [...out.matchAll(/<mergeCell ref="([A-Z]+)(\d+):([A-Z]+)(\d+)"\/>/g)]
    .filter((m) => !(m[1] === "A" && m[3] === "A" && Number(m[2]) >= FIRST_ROW))
    .map((m) => m[0]);
  for (const span of spans) if (span.to > span.from) merges.push(`<mergeCell ref="A${span.from}:A${span.to}"/>`);
  out = out.replace(/<mergeCells count="\d+">[\s\S]*?<\/mergeCells>/, `<mergeCells count="${merges.length}">${merges.join("")}</mergeCells>`);
  const pageBreak = spans.length > 2 ? spans[1].to : null;
  out = out.replace(
    /<rowBreaks[\s\S]*?<\/rowBreaks>/,
    pageBreak ? `<rowBreaks count="1" manualBreakCount="1"><brk id="${pageBreak}" min="0" max="16383" man="1"/></rowBreaks>` : "",
  );
  return out;
}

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
  /** One row per product of this sheet, in Sl. No order, with its group. */
  rows: StockSheetRow[];
}): Promise<Buffer> {
  if (opts.rows.length === 0) throw new Error("The sheet has no products");

  const zip = await JSZip.loadAsync(Buffer.from(STOCK_SHEET_TEMPLATE_BASE64, "base64"));
  const path = "xl/worksheets/sheet1.xml";
  let xml = layoutRows(await zip.file(path)!.async("string"), opts.rows.map((r) => r.group));

  xml = setCell(xml, "C1", opts.shift ? { kind: "text", value: opts.shift } : { kind: "empty" });
  xml = setCell(xml, "G1", { kind: "text", value: ddmmyyyy(opts.date) });
  xml = setCell(xml, "K1", opts.staffNames.length ? { kind: "text", value: opts.staffNames.join(", ") } : { kind: "empty" });
  xml = setCell(xml, "A2", { kind: "text", value: `Stock Closing Sheet - ${opts.location}` });

  opts.rows.forEach((row, i) => {
    const r = FIRST_ROW + i;
    if (i === 0 || opts.rows[i - 1].group !== row.group) xml = setCell(xml, `A${r}`, { kind: "text", value: row.group });
    xml = setCell(xml, `B${r}`, { kind: "number", value: i + 1 });
    xml = setCell(xml, `C${r}`, { kind: "text", value: row.name });

    const remarks = [row.remark, row.note].filter((t): t is string => Boolean(t?.trim())).join("; ");
    const values: [string, Content][] = [
      ["D", num(row.opening)],
      // In the report: every figure written, 0 included; not in the report: blank (the guide).
      ["E", num(row.received)],
      ["F", num(row.complimentary ?? null)],
      ["G", num(row.wastage)],
      ["I", num(row.sales)],
      ["J", num(row.vistaClosing)],
      ["K", num(row.physical)],
      ["M", num(row.returnToStore ?? null)],
      ["N", remarks ? { kind: "text", value: remarks } : { kind: "empty" }],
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
