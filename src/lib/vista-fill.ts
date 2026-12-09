import JSZip from "jszip";
import { vistaKey } from "./vista-products";

/**
 * Fills an uploaded Vista "Stock Closing Sheet" (.xlsx) with the physical closing
 * counts, changing nothing else.
 *
 * The file is edited in place at the XML level: only the "Physical Closing" cells of
 * the product rows are written (number values, each cell keeping its own style).
 * Every other cell, formula, style, merge, sheet and file part stays exactly as
 * uploaded. Formula cells are never overwritten. The workbook is flagged to
 * recalculate when opened, so the sheet's own formulas (Variance, …) use the new values.
 *
 * Positions are read from the same XML that is written, so what is matched is what
 * is filled. Pure apart from the zip handling, so it is unit-tested.
 */

export class VistaFileError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "VistaFileError";
  }
}

export type VistaFillReport = {
  /** Worksheet that was filled. */
  sheetName: string;
  /** Product rows found in the sheet. */
  rows: number;
  /** Rows whose Physical Closing was written. */
  filled: number;
  /** Sheet products with no closing count (cell left as it was). */
  notCounted: string[];
  /** Counted products whose name is not in the sheet (nothing written for them). */
  notInSheet: string[];
  /** Rows left alone because their Physical Closing cell holds a formula. */
  formulaCells: string[];
  /** Product names that appear more than once in the sheet (left as they were). */
  duplicates: string[];
  /** Rows whose Physical Closing already had a value, now replaced by the count. */
  replaced: string[];
  /** The sheet's DATE, when it could be read (YYYY-MM-DD). */
  sheetDate: string | null;
  /** Whether the sheet has a "Vista Closing" column (needed for the overall closing). */
  hasVistaClosing: boolean;
  /** Every product row in sheet order, with its Vista Closing figure. */
  vistaRows: { name: string; vistaClosing: number | null }[];
};

type Cell = {
  /** Offsets of the whole <c …>…</c> element in the sheet XML. */
  start: number;
  end: number;
  col: number;
  attrs: string;
  inner: string;
  hasRef: boolean;
};
type Row = {
  num: number;
  /** Offsets of the whole row element, and of its content (end of open tag … start of close tag). */
  start: number;
  end: number;
  contentStart: number;
  contentEnd: number;
  selfClosing: boolean;
  attrs: string;
  cells: Cell[];
};

const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
};
export function decodeXml(text: string): string {
  return text.replace(
    /&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi,
    (_, e: string) =>
      e[0] === "#"
        ? String.fromCodePoint(
            e[1] === "x" || e[1] === "X"
              ? parseInt(e.slice(2), 16)
              : parseInt(e.slice(1), 10),
          )
        : ENTITIES[e.toLowerCase()],
  );
}

const attr = (attrs: string, name: string): string | undefined => {
  const m = new RegExp(`(?:^|\\s)${name}\\s*=\\s*("([^"]*)"|'([^']*)')`).exec(
    attrs,
  );
  return m ? decodeXml(m[2] ?? m[3]) : undefined;
};

export function colNumber(letters: string): number {
  let n = 0;
  for (const ch of letters.toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n;
}
export function colLetters(n: number): string {
  let s = "";
  for (; n > 0; n = Math.floor((n - 1) / 26))
    s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}
const parseRef = (ref: string) => {
  const m = /^([A-Z]+)(\d+)$/i.exec(ref.replace(/\$/g, ""));
  return m ? { col: colNumber(m[1]), row: Number(m[2]) } : null;
};

/** Parses the rows and cells of a worksheet's <sheetData>, keeping their offsets. */
function parseSheetData(xml: string, p: string): Row[] {
  const open = new RegExp(`<${p}sheetData\\b[^>]*?(/?)>`).exec(xml);
  if (!open) throw new VistaFileError("The worksheet has no cell data.");
  if (open[1] === "/") return [];
  const dataEnd = xml.indexOf(`</${p}sheetData>`, open.index);
  if (dataEnd < 0) throw new VistaFileError("The worksheet could not be read.");

  const rows: Row[] = [];
  const rowRe = new RegExp(`<${p}row\\b([^>]*?)(/?)>`, "g");
  rowRe.lastIndex = open.index + open[0].length;
  let lastRow = 0;
  for (let m = rowRe.exec(xml); m && m.index < dataEnd; m = rowRe.exec(xml)) {
    const attrs = m[1];
    const selfClosing = m[2] === "/";
    const contentStart = m.index + m[0].length;
    const close = selfClosing
      ? contentStart
      : xml.indexOf(`</${p}row>`, contentStart);
    if (close < 0) throw new VistaFileError("The worksheet could not be read.");
    const end = selfClosing ? contentStart : close + `</${p}row>`.length;
    const r = attr(attrs, "r");
    const num = r ? Number(r) : lastRow + 1;
    lastRow = num;

    const cells: Cell[] = [];
    if (!selfClosing) {
      const cellRe = new RegExp(`<${p}c\\b([^>]*?)(/?)>`, "g");
      cellRe.lastIndex = contentStart;
      let lastCol = 0;
      for (
        let c = cellRe.exec(xml);
        c && c.index < close;
        c = cellRe.exec(xml)
      ) {
        const cAttrs = c[1];
        const innerStart = c.index + c[0].length;
        let cEnd = innerStart;
        let inner = "";
        if (c[2] !== "/") {
          const cClose = xml.indexOf(`</${p}c>`, innerStart);
          if (cClose < 0 || cClose > close)
            throw new VistaFileError("The worksheet could not be read.");
          inner = xml.slice(innerStart, cClose);
          cEnd = cClose + `</${p}c>`.length;
        }
        const ref = attr(cAttrs, "r");
        const pos = ref ? parseRef(ref) : null;
        const col = pos ? pos.col : lastCol + 1;
        lastCol = col;
        cells.push({
          start: c.index,
          end: cEnd,
          col,
          attrs: cAttrs,
          inner,
          hasRef: Boolean(pos),
        });
        cellRe.lastIndex = cEnd;
      }
    }
    rows.push({
      num,
      start: m.index,
      end,
      contentStart,
      contentEnd: close,
      selfClosing,
      attrs,
      cells,
    });
    rowRe.lastIndex = end;
  }
  return rows;
}

function readSharedStrings(xml: string | null): string[] {
  if (!xml) return [];
  const p = /<(\w+:)?sst\b/.exec(xml)?.[1] ?? "";
  const out: string[] = [];
  const siRe = new RegExp(`<${p}si\\b[^>]*?(?:/>|>([\\s\\S]*?)</${p}si>)`, "g");
  for (let m = siRe.exec(xml); m; m = siRe.exec(xml))
    out.push(textOf(m[1] ?? "", p));
  return out;
}

/** Text of <t> runs, skipping phonetic runs (<rPh>). */
function textOf(inner: string, p: string): string {
  const withoutPhonetic = inner.replace(
    new RegExp(`<${p}rPh\\b[\\s\\S]*?</${p}rPh>`, "g"),
    "",
  );
  let text = "";
  const tRe = new RegExp(`<${p}t\\b[^>]*?(?:/>|>([\\s\\S]*?)</${p}t>)`, "g");
  for (let m = tRe.exec(withoutPhonetic); m; m = tRe.exec(withoutPhonetic))
    text += decodeXml(m[1] ?? "");
  return text;
}

type Value =
  | { kind: "text"; text: string }
  | { kind: "number"; value: number }
  | { kind: "empty" };

function cellValue(cell: Cell, p: string, shared: string[]): Value {
  const t = attr(cell.attrs, "t");
  if (t === "inlineStr") {
    const is = new RegExp(`<${p}is\\b[^>]*>([\\s\\S]*?)</${p}is>`).exec(
      cell.inner,
    );
    return { kind: "text", text: is ? textOf(is[1], p) : "" };
  }
  const v = new RegExp(`<${p}v\\b[^>]*>([\\s\\S]*?)</${p}v>`).exec(cell.inner);
  if (!v) return { kind: "empty" };
  const raw = decodeXml(v[1]);
  if (t === "s") return { kind: "text", text: shared[Number(raw)] ?? "" };
  if (t === "str" || t === "e" || t === "b") return { kind: "text", text: raw };
  const n = Number(raw);
  return raw.trim() !== "" && Number.isFinite(n)
    ? { kind: "number", value: n }
    : { kind: "text", text: raw };
}

const label = (text: string) => text.replace(/\s+/g, " ").trim().toLowerCase();

/** Merged ranges: the top-left cell keeps the value; the other cells are covered. */
function mergedCovered(xml: string, p: string): Set<string> {
  const covered = new Set<string>();
  const re = new RegExp(`<${p}mergeCell\\b[^>]*\\bref\\s*=\\s*"([^"]+)"`, "g");
  for (let m = re.exec(xml); m; m = re.exec(xml)) {
    const [a, b] = m[1].split(":").map(parseRef);
    if (!a || !b) continue;
    for (let r = a.row; r <= b.row; r++)
      for (let c = a.col; c <= b.col; c++)
        if (r !== a.row || c !== a.col) covered.add(`${r}:${c}`);
  }
  return covered;
}

function excelSerialToIso(serial: number): string | null {
  if (!Number.isFinite(serial) || serial < 1 || serial > 2958465) return null;
  const ms = Math.round((Math.floor(serial) - 25569) * 86400000);
  return new Date(ms).toISOString().slice(0, 10);
}
function textToIso(text: string): string | null {
  const t = text.trim();
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(t);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(t);
  if (m) return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  return null;
}

type SheetRef = { name: string; path: string };

async function worksheets(zip: JSZip): Promise<SheetRef[]> {
  const workbook = await zip.file("xl/workbook.xml")?.async("string");
  const rels = await zip.file("xl/_rels/workbook.xml.rels")?.async("string");
  if (!workbook || !rels)
    throw new VistaFileError("This is not an Excel workbook (.xlsx).");
  const targets = new Map<string, string>();
  for (const m of rels.matchAll(/<(?:\w+:)?Relationship\b([^>]*)\/?>/g)) {
    const id = attr(m[1], "Id");
    const target = attr(m[1], "Target");
    if (id && target)
      targets.set(
        id,
        target.startsWith("/")
          ? target.slice(1)
          : `xl/${target}`.replace(/\/\.\//g, "/"),
      );
  }
  const out: SheetRef[] = [];
  for (const m of workbook.matchAll(/<(?:\w+:)?sheet\b([^>]*?)\/?>/g)) {
    const name = attr(m[1], "name");
    const id = /\b[\w]+:id\s*=\s*"([^"]+)"/.exec(m[1])?.[1];
    const path = id ? targets.get(id) : undefined;
    if (name !== undefined && path && zip.file(path)) out.push({ name, path });
  }
  return out;
}

type Layout = {
  ref: SheetRef;
  xml: string;
  prefix: string;
  rows: Row[];
  headerRow: number;
  descCol: number;
  closingCol: number;
  /** The "Vista Closing" column, when the sheet has one. */
  vistaCol: number | null;
  items: { row: Row; name: string; key: string; vistaClosing: number | null }[];
  sheetDate: string | null;
};

function findLayout(
  ref: SheetRef,
  xml: string,
  shared: string[],
): Layout | null {
  const prefix = /<(\w+:)?sheetData\b/.exec(xml)?.[1] ?? "";
  const rows = parseSheetData(xml, prefix);
  const covered = mergedCovered(xml, prefix);
  const textAt = (row: Row, cell: Cell) => {
    if (covered.has(`${row.num}:${cell.col}`)) return "";
    const v = cellValue(cell, prefix, shared);
    return v.kind === "text"
      ? v.text
      : v.kind === "number"
        ? String(v.value)
        : "";
  };

  let header: {
    row: Row;
    descCol: number;
    closingCol: number;
    vistaCol: number | null;
  } | null = null;
  for (const row of rows.slice(0, 60)) {
    const labels = row.cells.map((c) => ({
      col: c.col,
      text: label(textAt(row, c)),
    }));
    const desc = labels.filter((l) => l.text === "item description");
    const closing = labels.filter((l) => l.text === "physical closing");
    if (desc.length && closing.length) {
      if (desc.length > 1 || closing.length > 1) {
        throw new VistaFileError(
          `Sheet “${ref.name}” has more than one “Physical Closing” or “Item Description” heading in row ${row.num}.`,
        );
      }
      const vista = labels.filter((l) => l.text === "vista closing");
      header = {
        row,
        descCol: desc[0].col,
        closingCol: closing[0].col,
        vistaCol: vista.length === 1 ? vista[0].col : null,
      };
      break;
    }
  }
  if (!header) return null;

  const items: Layout["items"] = [];
  for (const row of rows) {
    if (row.num <= header.row.num) continue;
    const cell = row.cells.find((c) => c.col === header.descCol);
    if (!cell) continue;
    const name = textAt(row, cell).replace(/\s+/g, " ").trim();
    if (!name || label(name) === "item description") continue; // blank or a repeated heading
    // Vista's own closing figure (a formula's last calculated value counts too).
    let vistaClosing: number | null = null;
    const vc = header.vistaCol === null ? undefined : row.cells.find((c) => c.col === header.vistaCol);
    if (vc && !covered.has(`${row.num}:${vc.col}`)) {
      const v = cellValue(vc, prefix, shared);
      if (v.kind === "number") vistaClosing = v.value;
      else if (v.kind === "text" && v.text.trim() !== "" && Number.isFinite(Number(v.text))) vistaClosing = Number(v.text);
    }
    items.push({ row, name, key: vistaKey(name), vistaClosing });
  }

  // DATE: the first value to the right of a "DATE" label above the heading.
  let sheetDate: string | null = null;
  for (const row of rows) {
    if (row.num >= header.row.num || sheetDate) break;
    const i = row.cells.findIndex((c) => label(textAt(row, c)) === "date");
    if (i < 0) continue;
    for (const cell of row.cells.slice(i + 1)) {
      if (covered.has(`${row.num}:${cell.col}`)) continue;
      const v = cellValue(cell, prefix, shared);
      if (v.kind === "number") sheetDate = excelSerialToIso(v.value);
      else if (v.kind === "text" && v.text.trim())
        sheetDate = textToIso(v.text);
      else continue;
      break;
    }
  }

  return {
    ref,
    xml,
    prefix,
    rows,
    headerRow: header.row.num,
    descCol: header.descCol,
    closingCol: header.closingCol,
    vistaCol: header.vistaCol,
    items,
    sheetDate,
  };
}

/** The style a new cell in this column/row would show (row style, else column style). */
function defaultStyle(
  xml: string,
  prefix: string,
  row: Row,
  col: number,
): string | undefined {
  if (
    attr(row.attrs, "customFormat") === "1" ||
    attr(row.attrs, "customFormat") === "true"
  ) {
    const s = attr(row.attrs, "s");
    if (s) return s;
  }
  const colRe = new RegExp(`<${prefix}col\\b([^>]*?)/?>`, "g");
  for (let m = colRe.exec(xml); m; m = colRe.exec(xml)) {
    const min = Number(attr(m[1], "min"));
    const max = Number(attr(m[1], "max"));
    if (col >= min && col <= max) return attr(m[1], "style");
  }
  return undefined;
}

const numberText = (n: number) => {
  const s = String(n);
  if (!/^\d+(\.\d+)?$/.test(s))
    throw new VistaFileError(`Cannot write the quantity ${s}.`);
  return s;
};

/** Sets recalculation on open, without touching anything else in workbook.xml. */
export function withFullCalcOnLoad(workbook: string): string {
  const calc = /<(\w+:)?calcPr\b([^>]*?)(\/?)>/.exec(workbook);
  if (calc) {
    const attrs = /\bfullCalcOnLoad\s*=\s*"[^"]*"/.test(calc[2])
      ? calc[2].replace(/\bfullCalcOnLoad\s*=\s*"[^"]*"/, 'fullCalcOnLoad="1"')
      : `${calc[2]} fullCalcOnLoad="1"`;
    return (
      workbook.slice(0, calc.index) +
      `<${calc[1] ?? ""}calcPr${attrs}${calc[3]}>` +
      workbook.slice(calc.index + calc[0].length)
    );
  }
  const p = /<(\w+:)?workbook\b/.exec(workbook)?.[1] ?? "";
  // calcPr goes after sheets / functionGroups / externalReferences / definedNames (schema order).
  let at = -1;
  for (const tag of [
    "sheets",
    "functionGroups",
    "externalReferences",
    "definedNames",
  ]) {
    const close = new RegExp(`</${p}${tag}>|<${p}${tag}\\b[^>]*/>`, "g");
    for (let m = close.exec(workbook); m; m = close.exec(workbook))
      at = Math.max(at, m.index + m[0].length);
  }
  if (at < 0) throw new VistaFileError("The workbook could not be read.");
  return (
    workbook.slice(0, at) +
    `<${p}calcPr fullCalcOnLoad="1"/>` +
    workbook.slice(at)
  );
}

/**
 * Fills the Physical Closing column of the Vista sheet in `file`.
 * `totals`: vistaKey(product name) → the product's name and closing quantity.
 */
export async function fillVistaFile(
  file: ArrayBuffer | Uint8Array,
  totals: Map<string, { name: string; value: number }>,
): Promise<{ buffer: Buffer; report: VistaFillReport }> {
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(file);
  } catch {
    throw new VistaFileError(
      "This file is not an Excel .xlsx workbook. In Excel, use Save As → Excel Workbook (.xlsx) and upload that.",
    );
  }
  const sheets = await worksheets(zip);
  const shared = readSharedStrings(
    (await zip.file("xl/sharedStrings.xml")?.async("string")) ?? null,
  );

  const layouts: Layout[] = [];
  for (const ref of sheets) {
    const xml = await zip.file(ref.path)!.async("string");
    const layout = findLayout(ref, xml, shared);
    if (layout && layout.items.length) layouts.push(layout);
  }
  if (layouts.length === 0) {
    throw new VistaFileError(
      "No “Item Description” and “Physical Closing” columns were found. Upload the Vista Stock Closing Sheet.",
    );
  }
  if (layouts.length > 1) {
    throw new VistaFileError(
      `More than one sheet looks like a Stock Closing Sheet (${layouts.map((l) => `“${l.ref.name}”`).join(", ")}). Upload a file with one closing sheet.`,
    );
  }
  const layout = layouts[0];
  const { xml, prefix, closingCol } = layout;
  const covered = mergedCovered(xml, prefix);

  const seen = new Map<string, number>();
  for (const item of layout.items)
    seen.set(item.key, (seen.get(item.key) ?? 0) + 1);
  const duplicates = [
    ...new Set(
      layout.items.filter((i) => seen.get(i.key)! > 1).map((i) => i.name),
    ),
  ];

  const edits: { start: number; end: number; text: string }[] = [];
  const report: VistaFillReport = {
    sheetName: layout.ref.name,
    rows: layout.items.length,
    filled: 0,
    notCounted: [],
    notInSheet: [],
    formulaCells: [],
    duplicates,
    replaced: [],
    sheetDate: layout.sheetDate,
    hasVistaClosing: layout.vistaCol !== null,
    vistaRows: layout.items.map((i) => ({ name: i.name, vistaClosing: i.vistaClosing })),
  };

  for (const item of layout.items) {
    if (seen.get(item.key)! > 1) continue;
    const value = totals.get(item.key)?.value;
    if (value === undefined) {
      report.notCounted.push(item.name);
      continue;
    }
    const { row } = item;
    if (covered.has(`${row.num}:${closingCol}`)) {
      throw new VistaFileError(
        `The Physical Closing cell of “${item.name}” (row ${row.num}) is merged with another cell.`,
      );
    }
    const v = `<${prefix}v>${numberText(value)}</${prefix}v>`;
    const cell = row.cells.find((c) => c.col === closingCol);
    if (cell) {
      if (new RegExp(`<${prefix}f\\b`).test(cell.inner)) {
        report.formulaCells.push(item.name);
        continue;
      }
      if (cellValue(cell, prefix, shared).kind !== "empty")
        report.replaced.push(item.name);
      const attrs = cell.attrs.replace(/\s+t\s*=\s*("[^"]*"|'[^']*')/, "");
      edits.push({
        start: cell.start,
        end: cell.end,
        text: `<${prefix}c${attrs.replace(/\s*$/, "")}>${v}</${prefix}c>`,
      });
    } else {
      if (row.cells.some((c) => !c.hasRef)) {
        throw new VistaFileError(
          `Row ${row.num} of the sheet could not be read (cells without references).`,
        );
      }
      const style = defaultStyle(xml, prefix, row, closingCol);
      const text = `<${prefix}c r="${colLetters(closingCol)}${row.num}"${style ? ` s="${style}"` : ""}>${v}</${prefix}c>`;
      if (row.selfClosing) {
        const openTag = xml.slice(row.start, row.end).replace(/\s*\/>$/, ">");
        edits.push({
          start: row.start,
          end: row.end,
          text: `${openTag}${text}</${prefix}row>`,
        });
      } else {
        const next = row.cells.find((c) => c.col > closingCol);
        const at = next ? next.start : row.contentEnd;
        edits.push({ start: at, end: at, text });
      }
    }
    report.filled++;
  }

  const sheetKeys = new Set(layout.items.map((i) => i.key));
  report.notInSheet = [...totals]
    .filter(([k]) => !sheetKeys.has(k))
    .map(([, t]) => t.name);

  let out = xml;
  for (const e of edits.sort((a, b) => b.start - a.start))
    out = out.slice(0, e.start) + e.text + out.slice(e.end);
  zip.file(layout.ref.path, out);
  if (edits.length)
    zip.file(
      "xl/workbook.xml",
      withFullCalcOnLoad(await zip.file("xl/workbook.xml")!.async("string")),
    );

  const buffer = await zip.generateAsync({
    type: "nodebuffer",
    compression: "DEFLATE",
    compressionOptions: { level: 6 },
    mimeType:
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  return { buffer, report };
}
