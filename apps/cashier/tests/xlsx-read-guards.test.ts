import assert from "node:assert/strict";
import { test } from "node:test";
import JSZip from "jszip";
import { decodeXml, elements, readSpreadsheet, SpreadsheetError } from "../src/lib/xlsx-read";

const workbook = (sheet: string) => {
  const zip = new JSZip();
  zip.file("xl/workbook.xml", '<workbook><sheets><sheet name="S" r:id="rId1"/></sheets></workbook>');
  zip.file("xl/_rels/workbook.xml.rels", '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>');
  zip.file("xl/worksheets/sheet1.xml", sheet);
  return zip;
};

test("elements: finds each element once, skips longer names, handles self-closing ones", () => {
  const found = [...elements('<cols><col/></cols><c r="A1"><v>1</v></c><c r="B1"/>', "c")];
  assert.deepEqual(found, [
    { attrs: ' r="A1"', inner: "<v>1</v>" },
    { attrs: ' r="B1"', inner: null },
  ]);
});

test("a missing closing tag is refused at once instead of rescanning the file", async () => {
  const xml = "<worksheet><sheetData>" + '<row r="1"><c r="A1"><v>1</v></c>'.repeat(100_000) + "</sheetData></worksheet>";
  const started = Date.now();
  await assert.rejects(readSpreadsheet(await workbook(xml).generateAsync({ type: "uint8array" })), SpreadsheetError);
  assert.ok(Date.now() - started < 3000);
});

test("a zip bomb is refused once it unzips past the limit", async () => {
  const zip = workbook("<worksheet><sheetData/></worksheet>");
  zip.file("xl/sharedStrings.xml", " ".repeat(80 * 1024 * 1024));
  const bytes = await zip.generateAsync({ type: "uint8array", compression: "DEFLATE" });
  assert.ok(bytes.length < 1024 * 1024);
  await assert.rejects(readSpreadsheet(bytes), /too large/);
});

test("a bad row number is refused; a code point beyond Unicode reads as a replacement mark", async () => {
  await assert.rejects(
    readSpreadsheet(await workbook('<worksheet><sheetData><row r="0"><c><v>1</v></c></row></sheetData></worksheet>').generateAsync({ type: "uint8array" })),
    SpreadsheetError,
  );
  assert.equal(decodeXml("a&#x110000;b&amp;"), "a�b&");
  const [grid] = await readSpreadsheet(
    await workbook(
      '<worksheet><sheetData><row r="1"><c t="inlineStr"><is><t>x</t><rPh><t>y</t></rPh></is></c><c><v/></c><c><v>2</v></c></row></sheetData></worksheet>',
    ).generateAsync({ type: "uint8array" }),
  );
  assert.deepEqual(grid.rows, [["x", null, 2]]);
});

test("an .xls whose DIFAT chain loops is refused without running out of memory", async () => {
  const b = new Uint8Array(1024);
  [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1].forEach((v, i) => (b[i] = v));
  const dv = new DataView(b.buffer);
  dv.setUint16(0x1e, 9, true);
  dv.setUint16(0x20, 6, true);
  dv.setUint32(0x2c, 1, true);
  dv.setUint32(0x44, 0, true);
  dv.setUint32(0x48, 1_000_000, true);
  for (let i = 0; i < 109; i++) dv.setUint32(0x4c + i * 4, 0xffffffff, true);
  await assert.rejects(readSpreadsheet(b), SpreadsheetError);
  dv.setUint32(0x48, 1, true); // a DIFAT sector that points to itself
  await assert.rejects(readSpreadsheet(b), SpreadsheetError);
});
