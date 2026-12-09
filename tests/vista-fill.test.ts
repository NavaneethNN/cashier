import { test } from "node:test";
import assert from "node:assert/strict";
import ExcelJS from "exceljs";
import JSZip from "jszip";
import {
  fillVistaFile,
  VistaFileError,
  withFullCalcOnLoad,
} from "../src/lib/vista-fill";
import { vistaKey } from "../src/lib/vista-products";

const totalsOf = (entries: [string, number][]) =>
  new Map(entries.map(([name, value]) => [vistaKey(name), { name, value }]));

/** A Vista-like sheet: heading block, 12 columns, opening stock filled, formulas in Total and Variance. */
async function vistaWorkbook(
  opts: { prefilled?: boolean; formulaInClosing?: boolean } = {},
): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const notes = wb.addWorksheet("Notes");
  notes.getCell("A1").value = "Physical Closing"; // a stray label on another sheet (no Item Description)
  const ws = wb.addWorksheet("Stock Closing");
  ws.getCell("A1").value = "SHIFT";
  ws.getCell("G1").value = "DATE";
  ws.mergeCells("H1:I1");
  ws.getCell("H1").value = new Date(Date.UTC(2026, 11, 9));
  ws.getCell("H1").numFmt = "dd-mm-yyyy";
  ws.getCell("J1").value = "NAME";
  ws.mergeCells("A2:N2");
  ws.getCell("A2").value = "Stock Closing Sheet";
  const heads = [
    "Sl. No",
    "",
    "Item Description",
    "Opening\nStock",
    "Received",
    "Complimentary",
    "Wastage",
    "Total",
    "Sales",
    "Vista\nClosing",
    "Physical\nClosing",
    "Variance",
    "Return to\nStore",
    "Remarks",
  ];
  ws.mergeCells("A3:B3");
  heads.forEach((h, i) => h && (ws.getCell(3, i + 1).value = h));
  const items = [
    "VEG PUFF",
    "EGG PUFF",
    "SAMOSA",
    "MONSTER ULTRA",
    "MONSTER",
    "ICE CUP",
  ];
  items.forEach((name, i) => {
    const r = 4 + i;
    ws.getCell(r, 2).value = i + 1;
    ws.getCell(r, 3).value = name;
    ws.getCell(r, 4).value = 50 + i; // opening from Vista
    ws.getCell(r, 5).value = i;
    ws.getCell(r, 8).value = {
      formula: `D${r}+E${r}-F${r}-G${r}`,
      result: 50 + 2 * i,
    };
    ws.getCell(r, 10).value = 40 + i; // Vista closing
    if (name !== "EGG PUFF")
      ws.getCell(r, 11).style = {
        numFmt: "0.000",
        font: { bold: true },
        border: { top: { style: "thin" } },
      };
    ws.getCell(r, 12).value = { formula: `J${r}-K${r}`, result: 40 + i };
  });
  if (opts.prefilled) ws.getCell("K6").value = 123; // SAMOSA already has a value
  if (opts.formulaInClosing)
    ws.getCell("K8").value = { formula: "J8", result: 44 }; // MONSTER
  ws.getCell("C11").value = "Item Description"; // repeated heading further down
  ws.getCell("C12").value = "LOUNGE VEGPUFF";
  ws.getCell("L12").value = { formula: "J12-K12", result: 0 };
  ws.mergeCells("A4:A9");
  ws.getCell("A4").value = "Bakery Items";
  return Buffer.from(await wb.xlsx.writeBuffer());
}

async function entries(buf: Buffer | Uint8Array) {
  const zip = await JSZip.loadAsync(buf);
  const out = new Map<string, Uint8Array>();
  for (const [name, f] of Object.entries(zip.files))
    if (!f.dir) out.set(name, await f.async("uint8array"));
  return out;
}

async function cells(buf: Buffer | Uint8Array, sheet: string) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf as unknown as ArrayBuffer);
  const out = new Map<string, string>();
  wb.getWorksheet(sheet)!.eachRow({ includeEmpty: true }, (row) =>
    row.eachCell({ includeEmpty: true }, (c) =>
      out.set(
        c.address,
        JSON.stringify({ v: c.value, s: c.style, f: c.formula }),
      ),
    ),
  );
  return { out, wb };
}

test("fills only Physical Closing; every other byte and cell is unchanged", async () => {
  const original = await vistaWorkbook();
  const { buffer, report } = await fillVistaFile(
    original,
    totalsOf([
      ["VEG PUFF", 12],
      ["EGG PUFF", 0],
      ["SAMOSA", 7.125],
      ["monster ultra", 3], // matched case-insensitively
      ["LOUNGE VEGPUFF", 2],
      ["COCONATA DRINK", 5], // not on this sheet
    ]),
  );

  assert.equal(report.sheetName, "Stock Closing");
  assert.equal(report.rows, 7);
  assert.equal(report.filled, 5);
  assert.deepEqual(report.notCounted, ["MONSTER", "ICE CUP"]);
  assert.deepEqual(report.notInSheet, ["COCONATA DRINK"]);
  assert.deepEqual(report.formulaCells, []);
  assert.deepEqual(report.replaced, []);
  assert.equal(report.sheetDate, "2026-12-09");
  assert.equal(report.hasVistaClosing, true);
  assert.deepEqual(
    report.vistaRows.slice(0, 3),
    [
      { name: "VEG PUFF", vistaClosing: 40 },
      { name: "EGG PUFF", vistaClosing: 41 },
      { name: "SAMOSA", vistaClosing: 42 },
    ],
  );
  assert.deepEqual(report.vistaRows.at(-1), { name: "LOUNGE VEGPUFF", vistaClosing: null });

  // Zip parts: identical except the filled worksheet and the recalc flag in workbook.xml.
  const before = await entries(original);
  const after = await entries(buffer);
  assert.deepEqual([...after.keys()].sort(), [...before.keys()].sort());
  const changed = [...before.keys()].filter(
    (k) =>
      Buffer.compare(
        Buffer.from(before.get(k)!),
        Buffer.from(after.get(k)!),
      ) !== 0,
  );
  assert.deepEqual(changed.sort(), [
    "xl/workbook.xml",
    "xl/worksheets/sheet2.xml",
  ]);
  const wbBefore = Buffer.from(before.get("xl/workbook.xml")!).toString();
  assert.equal(
    Buffer.from(after.get("xl/workbook.xml")!).toString(),
    withFullCalcOnLoad(wbBefore),
  );

  // Cells: all equal except the five Physical Closing cells; their style is kept.
  const a = await cells(original, "Stock Closing");
  const b = await cells(buffer, "Stock Closing");
  const filled = { K4: 12, K5: 0, K6: 7.125, K7: 3, K12: 2 };
  for (const [addr, json] of a.out) {
    if (addr in filled) continue;
    assert.equal(b.out.get(addr), json, `${addr} changed`);
  }
  const ws = b.wb.getWorksheet("Stock Closing")!;
  for (const [addr, value] of Object.entries(filled))
    assert.equal(ws.getCell(addr).value, value, addr);
  assert.deepEqual(
    ws.getCell("K4").style,
    a.wb.getWorksheet("Stock Closing")!.getCell("K4").style,
    "style kept",
  );
  assert.equal(ws.getCell("K8").value, null, "MONSTER not counted: left empty");
  assert.deepEqual(
    ws.getCell("L4").value,
    { formula: "J4-K4", result: 40 },
    "formulas untouched",
  );
  assert.equal(ws.getCell("C11").value, "Item Description");
  assert.deepEqual(
    b.wb.worksheets.map((w) => w.name),
    ["Notes", "Stock Closing"],
  );
});

test("never overwrites a formula; reports a replaced value", async () => {
  const original = await vistaWorkbook({
    prefilled: true,
    formulaInClosing: true,
  });
  const { buffer, report } = await fillVistaFile(
    original,
    totalsOf([
      ["SAMOSA", 1],
      ["MONSTER", 9],
    ]),
  );
  assert.deepEqual(report.formulaCells, ["MONSTER"]);
  assert.deepEqual(report.replaced, ["SAMOSA"]);
  assert.equal(report.filled, 1);
  const ws = (await cells(buffer, "Stock Closing")).wb.getWorksheet(
    "Stock Closing",
  )!;
  assert.equal(ws.getCell("K6").value, 1);
  assert.deepEqual(ws.getCell("K8").value, { formula: "J8", result: 44 });
});

test("nothing counted: the file is returned unchanged", async () => {
  const original = await vistaWorkbook();
  const { buffer, report } = await fillVistaFile(original, new Map());
  assert.equal(report.filled, 0);
  const before = await entries(original);
  const after = await entries(buffer);
  for (const [k, v] of before)
    assert.equal(
      Buffer.compare(Buffer.from(v), Buffer.from(after.get(k)!)),
      0,
      k,
    );
});

test("refuses files that are not a single Vista closing sheet", async () => {
  await assert.rejects(
    fillVistaFile(Buffer.from("not a zip"), new Map()),
    VistaFileError,
  );

  const plain = new ExcelJS.Workbook();
  plain.addWorksheet("A").getCell("A1").value = "hello";
  await assert.rejects(
    fillVistaFile(Buffer.from(await plain.xlsx.writeBuffer()), new Map()),
    /No “Item Description”/,
  );

  const two = new ExcelJS.Workbook();
  for (const n of ["Gold", "Lobby"]) {
    const w = two.addWorksheet(n);
    w.getCell("A1").value = "Item Description";
    w.getCell("B1").value = "Physical Closing";
    w.getCell("A2").value = "VEG PUFF";
  }
  await assert.rejects(
    fillVistaFile(Buffer.from(await two.xlsx.writeBuffer()), new Map()),
    /More than one sheet/,
  );
});

test("hand-written XML: namespace prefix, inline strings, self-closing row, missing cell", async () => {
  const zip = new JSZip();
  zip.file("[Content_Types].xml", "<Types/>");
  zip.file(
    "xl/workbook.xml",
    `<?xml version="1.0"?><x:workbook xmlns:x="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><x:sheets><x:sheet name="Gold &amp; Co" sheetId="1" r:id="rId1"/></x:sheets><x:definedNames><x:definedName name="X">1</x:definedName></x:definedNames></x:workbook>`,
  );
  zip.file(
    "xl/_rels/workbook.xml.rels",
    `<Relationships><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/s1.xml"/></Relationships>`,
  );
  const sheet =
    `<x:worksheet xmlns:x="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><x:cols><x:col min="2" max="2" style="7"/></x:cols><x:sheetData>` +
    `<x:row r="1"><x:c r="A1" t="inlineStr"><x:is><x:t>Item Description</x:t></x:is></x:c><x:c r="B1" t="inlineStr"><x:is><x:r><x:t>Physical </x:t></x:r><x:r><x:t>Closing</x:t></x:r></x:is></x:c></x:row>` +
    `<x:row r="2"><x:c r="A2" t="inlineStr"><x:is><x:t>VEG PUFF</x:t></x:is></x:c><x:c r="C2"><x:v>5</x:v></x:c></x:row>` +
    `<x:row r="3"><x:c r="A3" t="inlineStr"><x:is><x:t>SAMOSA</x:t></x:is></x:c><x:c r="B3" s="2"/></x:row>` +
    `<x:row r="4" spans="1:3"/>` +
    `</x:sheetData></x:worksheet>`;
  zip.file("xl/worksheets/s1.xml", sheet);
  const { buffer, report } = await fillVistaFile(
    await zip.generateAsync({ type: "uint8array" }),
    totalsOf([
      ["VEG PUFF", 4.5],
      ["SAMOSA", 0],
    ]),
  );
  assert.equal(report.sheetName, "Gold & Co");
  assert.equal(report.filled, 2);
  const out = await JSZip.loadAsync(buffer);
  const xml = await out.file("xl/worksheets/s1.xml")!.async("string");
  assert.ok(
    xml.includes(
      `<x:c r="A2" t="inlineStr"><x:is><x:t>VEG PUFF</x:t></x:is></x:c><x:c r="B2" s="7"><x:v>4.5</x:v></x:c><x:c r="C2"><x:v>5</x:v></x:c>`,
    ),
    xml,
  );
  assert.ok(xml.includes(`<x:c r="B3" s="2"><x:v>0</x:v></x:c>`), xml);
  assert.ok(xml.includes(`<x:row r="4" spans="1:3"/>`));
  const wb = await out.file("xl/workbook.xml")!.async("string");
  assert.ok(
    wb.includes(`</x:definedNames><x:calcPr fullCalcOnLoad="1"/></x:workbook>`),
    wb,
  );
});

test("recalc flag: existing calcPr is updated, not duplicated", () => {
  assert.equal(
    withFullCalcOnLoad(
      `<workbook><sheets/><calcPr calcId="191029"/></workbook>`,
    ),
    `<workbook><sheets/><calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>`,
  );
  assert.equal(
    withFullCalcOnLoad(
      `<workbook><sheets/><calcPr fullCalcOnLoad="0" calcId="1"/></workbook>`,
    ),
    `<workbook><sheets/><calcPr fullCalcOnLoad="1" calcId="1"/></workbook>`,
  );
  assert.equal(
    withFullCalcOnLoad(`<workbook><sheets></sheets></workbook>`),
    `<workbook><sheets></sheets><calcPr fullCalcOnLoad="1"/></workbook>`,
  );
});
