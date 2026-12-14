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
  return text.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_, e: string) => {
    if (e[0] !== "#") return ENTITIES[e.toLowerCase()];
    const code = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
    // A code point Unicode doesn't have would make fromCodePoint throw: show a replacement mark.
    return Number.isInteger(code) && code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "\uFFFD";
  });
}

/**
 * Each <tag …>inner</tag> (or <tag …/>) in `xml`, in order, found with indexOf rather than a
 * lazy regex: a missing closing tag would make a regex rescan to the end of the file for every
 * opening tag (seconds to minutes on a crafted file), while this is one pass. Elements of the
 * same name must not nest, which holds for rows, cells, shared strings and text runs.
 */
export function* elements(xml: string, tag: string): Generator<{ attrs: string; inner: string | null }> {
  const open = `<${tag}`;
  const close = `</${tag}>`;
  let at = 0;
  for (;;) {
    const start = xml.indexOf(open, at);
    if (start < 0) return;
    const next = xml[start + open.length];
    // `<c` must not match `<cols`: the name has to end here.
    if (next !== ">" && next !== "/" && next !== " " && next !== "\t" && next !== "\n" && next !== "\r") {
      at = start + open.length;
      continue;
    }
    const tagEnd = xml.indexOf(">", start);
    if (tagEnd < 0) throw damaged();
    if (xml[tagEnd - 1] === "/") {
      yield { attrs: xml.slice(start + open.length, tagEnd - 1), inner: null };
      at = tagEnd + 1;
      continue;
    }
    const end = xml.indexOf(close, tagEnd + 1);
    if (end < 0) throw damaged();
    yield { attrs: xml.slice(start + open.length, tagEnd), inner: xml.slice(tagEnd + 1, end) };
    at = end + close.length;
  }
}

/** The inner text of the first <tag>…</tag>, or null. */
function first(xml: string, tag: string): string | null {
  for (const el of elements(xml, tag)) return el.inner;
  return null;
}

const damaged = () => new SpreadsheetError("This Excel file is damaged. Export the report from Vista again.");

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
  let plain = "";
  let at = 0;
  for (;;) {
    const ph = inner.indexOf(`<${p}rPh`, at);
    if (ph < 0) break;
    const end = inner.indexOf(`</${p}rPh>`, ph);
    if (end < 0) throw damaged();
    plain += inner.slice(at, ph);
    at = end + `</${p}rPh>`.length;
  }
  plain += inner.slice(at);
  let text = "";
  for (const t of elements(plain, `${p}t`)) text += decodeXml(t.inner ?? "");
  return text;
}

function sharedStrings(xml: string | undefined): string[] {
  if (!xml) return [];
  const p = /<(\w+:)?sst\b/.exec(xml)?.[1] ?? "";
  const out: string[] = [];
  for (const si of elements(xml, `${p}si`)) {
    if (out.length >= MAX_SHARED) throw damaged();
    out.push(textOf(si.inner ?? "", p));
  }
  return out;
}

const MAX_ROWS = 65536;
const MAX_SHARED = 1_000_000;
const MAX_COLS = 256;

function sheetGrid(name: string, xml: string, shared: string[]): Grid {
  const p = /<(\w+:)?sheetData\b/.exec(xml)?.[1] ?? "";
  const rows: CellValue[][] = [];
  let lastRow = 0;
  for (const row of elements(xml, `${p}row`)) {
    const r = attr(row.attrs, "r");
    const rowNum = r ? Number(r) : lastRow + 1;
    // A row number that isn't a whole number from 1 up is a damaged file.
    if (!Number.isInteger(rowNum) || rowNum < 1) throw damaged();
    lastRow = rowNum;
    if (!row.inner || rowNum > MAX_ROWS) continue;
    let lastCol = 0;
    for (const c of elements(row.inner, `${p}c`)) {
      const ref = attr(c.attrs, "r");
      const col = ref ? colNumber(/^\$?([A-Z]{1,3})/i.exec(ref)?.[1] ?? "A") : lastCol + 1;
      lastCol = col;
      if (col > MAX_COLS) continue;
      const inner = c.inner ?? "";
      const t = attr(c.attrs, "t");
      let value: CellValue = null;
      if (t === "inlineStr") {
        const is = first(inner, `${p}is`);
        value = is ? textOf(is, p) : "";
      } else {
        const v = first(inner, `${p}v`);
        if (v !== null) {
          const raw = decodeXml(v);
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

type ZipStream = {
  on(event: "data", fn: (chunk: Uint8Array) => void): ZipStream;
  on(event: "error", fn: (error: Error) => void): ZipStream;
  on(event: "end", fn: () => void): ZipStream;
  pause(): ZipStream;
  resume(): ZipStream;
};

/** Most text read out of one upload: a real Vista report unzips to well under 1 MB. */
const MAX_UNZIPPED = 64 * 1024 * 1024;

/**
 * Unzips one part of the workbook as text, stopping once the whole upload has unzipped to
 * more than MAX_UNZIPPED: a small "zip bomb" can otherwise expand to gigabytes. Counts the
 * bytes actually produced, not the sizes the zip claims, which a crafted file can fake.
 */
function readPart(zip: JSZip, path: string, budget: { left: number }): Promise<string | undefined> {
  const entry = zip.file(path);
  if (!entry) return Promise.resolve(undefined);
  return new Promise((resolve, reject) => {
    const decoder = new TextDecoder();
    let text = "";
    let done = false;
    // JSZip's own chunked reader (present at runtime, missing from its type definitions).
    const stream = (entry as unknown as { internalStream(type: "uint8array"): ZipStream }).internalStream("uint8array");
    stream
      .on("data", (chunk: Uint8Array) => {
        if (done) return;
        budget.left -= chunk.length;
        if (budget.left < 0) {
          done = true;
          stream.pause();
          reject(new SpreadsheetError("This file is too large to read. Upload the report exported from Vista."));
          return;
        }
        text += decoder.decode(chunk, { stream: true });
      })
      .on("error", (error: Error) => {
        if (done) return;
        done = true;
        reject(error instanceof SpreadsheetError ? error : damaged());
      })
      .on("end", () => {
        if (done) return;
        done = true;
        resolve(text + decoder.decode());
      })
      .resume();
  });
}

export async function readXlsx(file: Uint8Array): Promise<Grid[]> {
  const budget = { left: MAX_UNZIPPED };
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(file);
  } catch {
    throw new SpreadsheetError("This file is not an Excel workbook (.xls or .xlsx).");
  }
  const workbook = await readPart(zip, "xl/workbook.xml", budget);
  const rels = await readPart(zip, "xl/_rels/workbook.xml.rels", budget);
  if (!workbook || !rels) throw new SpreadsheetError("This file is not an Excel workbook (.xls or .xlsx).");
  const targets = new Map<string, string>();
  for (const m of rels.matchAll(/<(?:\w+:)?Relationship\b([^>]*)\/?>/g)) {
    const id = attr(m[1], "Id");
    const target = attr(m[1], "Target");
    if (id && target)
      targets.set(id, target.startsWith("/") ? target.slice(1) : `xl/${target}`.replace(/\/\.\//g, "/"));
  }
  const shared = sharedStrings(await readPart(zip, "xl/sharedStrings.xml", budget));
  const grids: Grid[] = [];
  for (const m of workbook.matchAll(/<(?:\w+:)?sheet\b([^>]*?)\/?>/g)) {
    const name = attr(m[1], "name") ?? `Sheet${grids.length + 1}`;
    const id = /\b\w+:id\s*=\s*"([^"]+)"/.exec(m[1])?.[1];
    const path = id ? targets.get(id) : undefined;
    const xml = path ? await readPart(zip, path, budget) : undefined;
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
