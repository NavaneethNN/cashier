/**
 * Reads the cells of a legacy Excel 97–2003 workbook (.xls, BIFF8), such as the
 * reports Vista exports through Crystal Reports. No formatting, only values.
 *
 * The file is an OLE compound file holding a "Workbook" stream of BIFF records.
 * Supported cell records: LABELSST (shared strings, with CONTINUE), LABEL, RSTRING,
 * NUMBER, RK, MULRK, FORMULA (its cached value, incl. a following STRING) and
 * BOOLERR. Password-protected files and the older BIFF5 format are refused with a
 * clear message. Pure, so it is unit-tested.
 */

export class SpreadsheetError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SpreadsheetError";
  }
}

export type CellValue = string | number | boolean | null;
/** A worksheet as rows of cells (0-based; missing cells are null). */
export type Grid = { name: string; rows: CellValue[][] };

const CFB_MAGIC = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
const ENDOFCHAIN = 0xfffffffe;
const FREESECT = 0xffffffff;

export const isCompoundFile = (b: Uint8Array) =>
  b.length >= 512 && CFB_MAGIC.every((v, i) => b[i] === v);

const bad = () =>
  new SpreadsheetError(
    "This .xls file could not be read. Export the report from Vista again, or open it in Excel and save it as .xlsx.",
  );

/** The streams of an OLE compound file, by (case-insensitive) name. */
function readCompoundFile(b: Uint8Array): Map<string, Uint8Array> {
  if (!isCompoundFile(b)) throw bad();
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const u32 = (o: number) => {
    if (o + 4 > b.length) throw bad();
    return dv.getUint32(o, true);
  };
  const sectorShift = dv.getUint16(0x1e, true);
  const miniShift = dv.getUint16(0x20, true);
  if ((sectorShift !== 9 && sectorShift !== 12) || miniShift !== 6) throw bad();
  const sectorSize = 1 << sectorShift;
  const miniSize = 1 << miniShift;
  const numFat = u32(0x2c);
  const firstDir = u32(0x30);
  const miniCutoff = u32(0x38);
  const firstMiniFat = u32(0x3c);
  let difatSector = u32(0x44);
  const numDifat = u32(0x48);
  const sectorOffset = (n: number) => (n + 1) * sectorSize;
  const perSector = sectorSize / 4;
  // Every count and chain is bounded by the sectors the file really has, so a corrupt or
  // crafted header (huge counts, a chain that loops) is refused instead of exhausting memory.
  const fileSectors = Math.ceil(b.length / sectorSize);
  if (numFat > fileSectors || numDifat > fileSectors) throw bad();

  // DIFAT → FAT sectors.
  const fatSectors: number[] = [];
  for (let i = 0; i < 109 && fatSectors.length < numFat; i++) {
    const s = u32(0x4c + i * 4);
    if (s !== FREESECT) fatSectors.push(s);
  }
  const seenDifat = new Set<number>();
  for (let d = 0; d < numDifat && difatSector !== ENDOFCHAIN; d++) {
    if (seenDifat.has(difatSector) || difatSector >= fileSectors) throw bad();
    seenDifat.add(difatSector);
    const off = sectorOffset(difatSector);
    for (let i = 0; i < perSector - 1 && fatSectors.length < numFat; i++) {
      const s = u32(off + i * 4);
      if (s !== FREESECT) fatSectors.push(s);
    }
    difatSector = u32(off + (perSector - 1) * 4);
  }
  if (fatSectors.some((s) => s >= fileSectors)) throw bad();
  const fat = new Uint32Array(fatSectors.length * perSector);
  fatSectors.forEach((s, i) => {
    const off = sectorOffset(s);
    for (let j = 0; j < perSector; j++) fat[i * perSector + j] = u32(off + j * 4);
  });

  // A chain visits each sector at most once (a repeat means it loops) and only sectors that exist.
  const chain = (start: number, table: Uint32Array, limit: number) => {
    const out: number[] = [];
    const seen = new Uint8Array(Math.min(table.length, limit));
    for (let s = start; s !== ENDOFCHAIN; s = table[s]) {
      if (s >= seen.length || seen[s]) throw bad();
      seen[s] = 1;
      out.push(s);
    }
    return out;
  };
  const readChain = (start: number, size?: number) => {
    const sectors = chain(start, fat, fileSectors);
    const out = new Uint8Array(sectors.length * sectorSize);
    sectors.forEach((s, i) => {
      const off = sectorOffset(s);
      if (off + sectorSize > b.length) {
        // The last sector of a file may be cut short.
        out.set(b.subarray(off, Math.min(b.length, off + sectorSize)), i * sectorSize);
      } else out.set(b.subarray(off, off + sectorSize), i * sectorSize);
    });
    return size === undefined ? out : out.subarray(0, size);
  };

  const dir = readChain(firstDir);
  const ddv = new DataView(dir.buffer, dir.byteOffset, dir.byteLength);
  type Entry = { name: string; type: number; start: number; size: number };
  const entries: Entry[] = [];
  for (let off = 0; off + 128 <= dir.length; off += 128) {
    const nameLen = ddv.getUint16(off + 0x40, true);
    const type = dir[off + 0x42];
    if (type === 0) continue;
    let name = "";
    for (let i = 0; i + 2 < nameLen && i < 64; i += 2)
      name += String.fromCharCode(ddv.getUint16(off + i, true));
    entries.push({
      name,
      type,
      start: ddv.getUint32(off + 0x74, true),
      size: ddv.getUint32(off + 0x78, true),
    });
  }
  const root = entries.find((e) => e.type === 5);
  if (!root) throw bad();

  let miniStream: Uint8Array | null = null;
  let miniFat: Uint32Array | null = null;
  const streams = new Map<string, Uint8Array>();
  for (const e of entries) {
    if (e.type !== 2) continue;
    let data: Uint8Array;
    if (e.size < miniCutoff) {
      if (!miniStream) {
        miniStream = readChain(root.start, root.size);
        const mf = firstMiniFat === ENDOFCHAIN ? new Uint8Array(0) : readChain(firstMiniFat);
        const mdv = new DataView(mf.buffer, mf.byteOffset, mf.byteLength);
        miniFat = new Uint32Array(mf.length / 4);
        for (let i = 0; i < miniFat.length; i++) miniFat[i] = mdv.getUint32(i * 4, true);
      }
      const sectors = chain(e.start, miniFat!, Math.ceil(miniStream.length / miniSize));
      data = new Uint8Array(sectors.length * miniSize);
      sectors.forEach((s, i) =>
        data.set(miniStream!.subarray(s * miniSize, (s + 1) * miniSize), i * miniSize),
      );
      data = data.subarray(0, e.size);
    } else data = readChain(e.start, e.size);
    streams.set(e.name.toLowerCase(), data);
  }
  return streams;
}

/** RK-encoded number. */
function rk(v: number): number {
  let n: number;
  if (v & 2) n = v >> 2;
  else {
    const buf = new DataView(new ArrayBuffer(8));
    buf.setUint32(0, v & 0xfffffffc, false);
    buf.setUint32(4, 0, false);
    n = buf.getFloat64(0, false);
  }
  return v & 1 ? n / 100 : n;
}

/** Reads BIFF records' bytes as one stream, crossing CONTINUE records for strings. */
class SegmentReader {
  private seg = 0;
  private pos = 0;
  constructor(private segments: Uint8Array[]) {}
  private ensure() {
    while (this.seg < this.segments.length && this.pos >= this.segments[this.seg].length) {
      this.seg++;
      this.pos = 0;
    }
    if (this.seg >= this.segments.length) throw bad();
  }
  u8() {
    this.ensure();
    return this.segments[this.seg][this.pos++];
  }
  u16() {
    return this.u8() | (this.u8() << 8);
  }
  u32() {
    return (this.u16() | (this.u16() << 16)) >>> 0;
  }
  skip(n: number) {
    for (let i = 0; i < n; i++) this.u8();
  }
  atSegmentEnd() {
    return this.pos >= this.segments[this.seg].length;
  }
  /** An XLUnicodeRichExtendedString; character data that is split re-reads the flags. */
  unicodeString(): string {
    const cch = this.u16();
    let flags = this.u8();
    const runs = flags & 0x08 ? this.u16() : 0;
    const ext = flags & 0x04 ? this.u32() : 0;
    let s = "";
    for (let i = 0; i < cch; i++) {
      if (this.atSegmentEnd() && this.seg + 1 < this.segments.length) {
        this.seg++;
        this.pos = 0;
        flags = (flags & ~1) | (this.u8() & 1);
      }
      s += String.fromCharCode(flags & 1 ? this.u16() : this.u8());
    }
    this.skip(runs * 4 + ext);
    return s;
  }
}

/** A string inside a single record (LABEL, STRING…): u16 length, flags, characters. */
function recordString(d: Uint8Array, off: number): string {
  if (off + 3 > d.length) return "";
  const cch = d[off] | (d[off + 1] << 8);
  const wide = d[off + 2] & 1;
  let s = "";
  let p = off + 3;
  for (let i = 0; i < cch && p < d.length; i++) {
    if (wide) {
      s += String.fromCharCode(d[p] | (d[p + 1] << 8));
      p += 2;
    } else s += String.fromCharCode(d[p++]);
  }
  return s;
}

const MAX_ROWS = 65536;
const MAX_COLS = 256;

/** Reads every worksheet of a BIFF8 .xls workbook into grids. */
export function readXls(file: Uint8Array): Grid[] {
  const streams = readCompoundFile(file);
  const wb = streams.get("workbook");
  if (!wb) {
    if (streams.has("book"))
      throw new SpreadsheetError(
        "This .xls file uses the old Excel 5 format. Open it in Excel and save it as .xlsx, then upload that.",
      );
    throw bad();
  }
  const dv = new DataView(wb.buffer, wb.byteOffset, wb.byteLength);

  // Records: type, data.
  const records: { type: number; data: Uint8Array }[] = [];
  for (let off = 0; off + 4 <= wb.length; ) {
    const type = dv.getUint16(off, true);
    const len = dv.getUint16(off + 2, true);
    if (off + 4 + len > wb.length) break;
    records.push({ type, data: wb.subarray(off + 4, off + 4 + len) });
    off += 4 + len;
  }

  const sst: string[] = [];
  const sheetNames: string[] = [];
  const grids: Grid[] = [];
  let current: Grid | null = null;
  let depth = 0;
  let sheetIndex = 0;
  let inChart = false;
  let pendingString: { row: number; col: number } | null = null;

  const set = (row: number, col: number, v: CellValue) => {
    if (!current || inChart || row >= MAX_ROWS || col >= MAX_COLS) return;
    const rows = current.rows;
    while (rows.length <= row) rows.push([]);
    const r = rows[row];
    while (r.length < col) r.push(null);
    r[col] = v;
  };

  for (let i = 0; i < records.length; i++) {
    const { type, data } = records[i];
    const d = new DataView(data.buffer, data.byteOffset, data.byteLength);
    const u16 = (o: number) => (o + 2 <= data.length ? d.getUint16(o, true) : 0);
    switch (type) {
      case 0x0809: {
        // BOF
        // Substreams follow one another (globals, then each sheet); a chart
        // embedded in a sheet nests its own BOF … EOF.
        depth++;
        const kind = u16(2);
        if (depth === 1 && u16(0) !== 0x0600)
          throw new SpreadsheetError(
            "This .xls file uses an old Excel format. Open it in Excel and save it as .xlsx, then upload that.",
          );
        if (depth === 1 && kind === 0x0010) {
          current = { name: sheetNames[sheetIndex] ?? `Sheet${sheetIndex + 1}`, rows: [] };
          grids.push(current);
        }
        if (depth === 1 && kind !== 0x0005) sheetIndex++;
        if (depth > 1) inChart = true;
        break;
      }
      case 0x000a: // EOF
        depth = Math.max(0, depth - 1);
        if (depth === 0) current = null;
        if (depth <= 1) inChart = false;
        break;
      case 0x002f: // FILEPASS
        throw new SpreadsheetError(
          "This .xls file is password-protected. Remove the password and upload it again.",
        );
      case 0x0085: // BOUNDSHEET
        if (data.length >= 8) {
          // ShortXLUnicodeString: u8 length, u8 flags, characters.
          const cch = data[6];
          const wide = data[7] & 1;
          let name = "";
          for (let k = 0, p = 8; k < cch && p < data.length; k++, p += wide ? 2 : 1)
            name += String.fromCharCode(wide ? data[p] | (data[p + 1] << 8) : data[p]);
          sheetNames.push(name);
        }
        break;
      case 0x00fc: {
        // SST (+ CONTINUE)
        const segments = [data.subarray(8)];
        while (records[i + 1]?.type === 0x003c) segments.push(records[++i].data);
        const unique = data.length >= 8 ? d.getUint32(4, true) : 0;
        const reader = new SegmentReader(segments);
        try {
          for (let k = 0; k < unique; k++) sst.push(reader.unicodeString());
        } catch {
          throw bad();
        }
        break;
      }
      case 0x00fd: // LABELSST
        if (data.length >= 10) set(u16(0), u16(2), sst[d.getUint32(6, true)] ?? "");
        break;
      case 0x0204: // LABEL
      case 0x00d6: // RSTRING
        if (data.length >= 9) set(u16(0), u16(2), recordString(data, 6));
        break;
      case 0x0203: // NUMBER
        if (data.length >= 14) set(u16(0), u16(2), d.getFloat64(6, true));
        break;
      case 0x027e: // RK
        if (data.length >= 10) set(u16(0), u16(2), rk(d.getUint32(6, true)));
        break;
      case 0x00bd: {
        // MULRK
        const row = u16(0);
        const first = u16(2);
        const count = (data.length - 6) / 6;
        for (let k = 0; k < count; k++)
          set(row, first + k, rk(d.getUint32(4 + k * 6 + 2, true)));
        break;
      }
      case 0x0006: {
        // FORMULA: cached result
        if (data.length < 14) break;
        const row = u16(0);
        const col = u16(2);
        if (u16(12) === 0xffff) {
          const kind = data[6];
          if (kind === 0) pendingString = { row, col };
          else if (kind === 1) set(row, col, data[8] !== 0);
          else set(row, col, null);
        } else set(row, col, d.getFloat64(6, true));
        break;
      }
      case 0x0207: // STRING (a formula's text result)
        if (pendingString) set(pendingString.row, pendingString.col, recordString(data, 0));
        pendingString = null;
        break;
      case 0x0205: // BOOLERR
        if (data.length >= 8) set(u16(0), u16(2), data[7] ? null : data[6] !== 0);
        break;
    }
  }
  if (grids.length === 0) throw bad();
  return grids;
}
