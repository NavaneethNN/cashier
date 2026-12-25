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
 *   or as the admin changed them), F Complimentary and N Return to Store (blank
 *   unless the admin filled them), K Physical Closing (the staff counts, or the
 *   admin's), L Prev. Shift Difference (the previous shift's difference of the product,
 *   carried into this shift's Vista opening), N Physical Opening (the store's, or carried
 *   forward from the closing count), P Return to Store and Q Remarks (the sheet's remark
 *   and the admin's note); H Total, M Variance and O Physical Variance are formulas:
 *     H = D + E          (written as the template's formula; blank when D:G and I are empty)
 *     M = K − J          (blank until a physical closing is entered)
 *     M = K − J − L      (when the sheet takes the previous shift's difference off)
 *     O = K − (N + E − I − G)   (blank without a physical opening, a physical closing
 *                                or the Vista report)
 * The template has no columns L, N and O of its own: L is inserted before its Variance
 * (which moves to M), and N and O after it, so Return to Store and Remarks move to P and Q.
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
  /** The previous shift's difference of the product (shortage below zero, excess above), or blank. */
  prevShortage?: number | null;
  /** The physical opening (blank when not entered). */
  physicalOpening?: number | null;
  /** Physical closing − (Physical opening + Received − Sales − Wastage), or blank (see physical-opening.ts). */
  physicalVariance?: number | null;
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

const colNumber = (letters: string) => [...letters].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0);
const colLetters = (n: number): string => (n <= 26 ? String.fromCharCode(64 + n) : colLetters(Math.floor((n - 1) / 26)) + String.fromCharCode(65 + ((n - 1) % 26)));
/**
 * The template with a new column at `letter`, after the column before it: cells, column
 * widths, merges and the used range from `letter` on move one column right. Each row gets
 * a new cell styled as the cell before it; row 3 holds `header`. No formula refers to the
 * columns that move, so the formulas stay as they are.
 */
function insertColumn(xml: string, letter: string, header: string, width: number): string {
  const at = colNumber(letter);
  const before = colLetters(at - 1);
  const shift = (ref: string) => {
    const m = /^([A-Z]+)(\d+)$/.exec(ref);
    if (!m) return ref;
    const n = colNumber(m[1]);
    return n >= at ? `${colLetters(n + 1)}${m[2]}` : ref;
  };
  let out = xml.replace(/(<c r=")([A-Z]+\d+)(")/g, (_, a: string, ref: string, b: string) => a + shift(ref) + b);
  out = out.replace(/<mergeCell ref="([A-Z]+\d+):([A-Z]+\d+)"\/>/g, (_, a: string, b: string) => `<mergeCell ref="${shift(a)}:${shift(b)}"/>`);
  out = out.replace(/<dimension ref="([A-Z]+\d+):([A-Z]+\d+)"\/>/, (_, a: string, b: string) => `<dimension ref="${a}:${shift(b)}"/>`);
  out = out.replace(/<col ([^>]*?)min="(\d+)" max="(\d+)"\/>/g, (whole, attrs: string, min: string, max: string) =>
    Number(min) >= at ? `<col ${attrs}min="${Number(min) + 1}" max="${Number(max) + 1}"/>` : whole,
  );
  out = out.replace(
    new RegExp(`(<col [^>]*min="${at - 1}" max="${at - 1}"/>)`),
    `$1<col width="${width}" customWidth="1" min="${at}" max="${at}"/>`,
  );
  // The new cell in every row, after the column before it, styled as that cell.
  out = out.replace(new RegExp(`<c r="${before}(\\d+)"([^>]*?)(/>|>[\\s\\S]*?</c>)`, "g"), (cell: string, row: string, attrs: string) => {
    const style = /\ss="(\d+)"/.exec(attrs)?.[1];
    const s = style ? ` s="${style}"` : "";
    if (row === "3") return `${cell}<c r="${letter}3"${s} t="inlineStr"><is><t>${header}</t></is></c>`;
    return `${cell}<c r="${letter}${row}"${s}/>`;
  });
  return out;
}

/** The template's columns: L (Prev. Shift Difference) before its Variance, N and O (Physical Opening, Physical Variance) after it. */
const extraColumns = (xml: string) =>
  insertColumn(insertColumn(insertColumn(xml, "L", "Prev. Shift Difference", 12), "N", "Physical Opening", 12), "O", "Physical Variance", 12);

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
  out = out.replace(/<dimension ref="A1:([A-Z]+)\d+"\/>/, (_, col: string) => `<dimension ref="A1:${col}${last}"/>`);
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

/** A cell's figure as the template's formulas read it: a number, or a typed sum such as 10+2 (as its Total and Variance do). */
const typedSum = (ref: string) => `SUMPRODUCT(--(0&amp;TRIM(MID(SUBSTITUTE(${ref},"+",REPT(" ",50)),(ROW($A$1:$A$10)-1)*50+1,50))))`;
/** A Vista figure (may be below zero), blank read as 0, as the template's Variance reads J. */
const vistaFigure = (ref: string) => `IF(${ref}="",0,${ref})`;

/** O = K − (N + E − I − G): Physical closing − (Physical opening + Received − Sales − Wastage); blank without K or N. */
export const physicalVarianceFormula = (r: number) =>
  `IF(OR(K${r}="",N${r}=""),"",${typedSum(`K${r}`)}-(${typedSum(`N${r}`)}+${vistaFigure(`E${r}`)}-${vistaFigure(`I${r}`)}-${vistaFigure(`G${r}`)}))`;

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
  /** Variance takes the previous shift's difference off (M = K − J − L). */
  carry?: boolean;
}): Promise<Buffer> {
  if (opts.rows.length === 0) throw new Error("The sheet has no products");

  const zip = await JSZip.loadAsync(Buffer.from(STOCK_SHEET_TEMPLATE_BASE64, "base64"));
  const path = "xl/worksheets/sheet1.xml";
  let xml = layoutRows(extraColumns(await zip.file(path)!.async("string")), opts.rows.map((r) => r.group));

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
      ["L", num(row.prevShortage ?? null)],
      ["N", num(row.physicalOpening ?? null)],
      ["P", num(row.returnToStore ?? null)],
      ["Q", remarks ? { kind: "text", value: remarks } : { kind: "empty" }],
    ];
    for (const [col, content] of values) xml = setCell(xml, `${col}${r}`, content);

    // Formula values, as the sheet's formulas calculate them.
    const shown = (c: Content) => c.kind === "number";
    const [d, e, f, g, ii] = [values[0][1], values[1][1], values[2][1], values[3][1], values[4][1]];
    const totalBlank = ![d, e, f, g, ii].some(shown);
    const total = totalBlank ? "" : (milli(row.opening ?? 0) + milli(e.kind === "number" ? e.value : 0)) / M;
    xml = setCell(xml, `H${r}`, { kind: "formula", formula: formulaOf(xml, `H${r}`), value: total });
    const carried = opts.carry ? milli(row.prevShortage ?? 0) : 0;
    const variance = row.physical === null ? "" : (milli(row.physical) - milli(row.vistaClosing ?? 0) - carried) / M;
    const plain = formulaOf(xml, `M${r}`);
    const tail = `-IF(J${r}="",0,J${r}))`;
    if (opts.carry && !plain.endsWith(tail)) throw new Error(`Template Variance formula in M${r} is not K − J`);
    const formula = opts.carry ? `${plain.slice(0, -tail.length)}-IF(J${r}="",0,J${r})-IF(L${r}="",0,L${r}))` : plain;
    xml = setCell(xml, `M${r}`, { kind: "formula", formula, value: variance });
    // Physical Variance: written as a formula only where the sheet has one (opening, closing and Vista report in).
    const pv = row.physicalVariance ?? null;
    xml = setCell(
      xml,
      `O${r}`,
      pv === null
        ? { kind: "empty" }
        : { kind: "formula", formula: physicalVarianceFormula(r), value: pv },
    );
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
