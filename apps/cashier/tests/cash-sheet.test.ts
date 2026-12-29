import { test } from "node:test";
import assert from "node:assert/strict";
import { buildCashSheet, sheetTotals } from "../src/lib/cash-sheet";
import type { AdminCashRow } from "../src/lib/data/cash";
import { linesOf, mustDeclare, reportLines, tookMoney, type VistaReportLine } from "../src/lib/vista-cash";

function row(userId: string, name: string, opts: { cash?: number; card?: number; vCash?: number; vCard?: number } = {}): AdminCashRow {
  const declared = opts.cash !== undefined;
  return {
    userId,
    fullName: name,
    username: userId,
    shift: null,
    weekOff: false,
    declaration: declared
      ? ({
          id: `d-${userId}`,
          cash: opts.cash!,
          card: opts.card ?? 0,
          status: "SUBMITTED",
          counts: {},
          change: 0,
          version: 1,
        } as unknown as AdminCashRow["declaration"])
      : null,
    recon: opts.vCash !== undefined ? ({ expectedCash: opts.vCash, expectedCard: opts.vCard ?? 0 } as unknown as AdminCashRow["recon"]) : null,
  } as unknown as AdminCashRow;
}

const line = (vistaId: string, userId: string | null, cash: number, card: number): VistaReportLine => ({
  vistaId,
  vistaName: `V${vistaId}`,
  userId,
  cash,
  card,
  creditCard: card,
  paytm: 0,
});

test("with a Vista report only its users are listed; others who declared are kept apart", () => {
  const rows = [row("1001", "Zara", { cash: 1000, card: 0, vCash: 1500, vCard: 0 }), row("1002", "Arun"), row("1003", "Bala", { cash: 500 })];
  const report = { lines: [line("1001", "1001", 1500, 0), line("9999", null, 300, 0), line("1004", "1004", 0, 0)] };
  const sheet = buildCashSheet(report, rows);
  assert.deepEqual(
    sheet.lines.map((l) => l.name),
    ["V9999", "Zara"],
  );
  assert.equal(sheet.lines[1].result?.overall, -500);
  assert.equal(sheet.lines[0].row, null);
  assert.equal(sheet.lines[0].vistaCash, 300);
  assert.deepEqual(
    sheet.notInReport.map((l) => l.name),
    ["Bala"],
  );
});

test("without a report: everyone who declared or has Vista figures, in name order", () => {
  const rows = [row("1", "Zara", { cash: 100 }), row("2", "Arun"), row("3", "Bala", { vCash: 10 })];
  const sheet = buildCashSheet(null, rows);
  assert.deepEqual(
    sheet.lines.map((l) => l.name),
    ["Bala", "Zara"],
  );
  assert.equal(sheet.notInReport.length, 0);
});

test("totals split shortages and excesses", () => {
  const rows = [
    row("a", "A", { cash: 1000, card: 0, vCash: 1500, vCard: 0 }),
    row("b", "B", { cash: 2000, card: 100, vCash: 1000, vCard: 100 }),
    row("c", "C", { cash: 50, card: 0, vCash: 50, vCard: 0 }),
  ];
  const t = sheetTotals(buildCashSheet(null, rows).lines);
  assert.equal(t.short, -500);
  assert.equal(t.excess, 1000);
  assert.equal(t.net, 500);
  assert.equal(t.compared, 3);
});

test("who must declare: matched to a staff account and took cash or card", () => {
  const lines = [line("1", "u1", 100, 0), line("2", null, 100, 0), line("3", "u3", 0, 0), line("4", "u4", 0, 250)];
  assert.deepEqual([...mustDeclare(lines)].sort(), ["u1", "u4"]);
  assert.equal(tookMoney({ cash: 0, card: 0 }), false);
});

test("saved report lines round-trip and skip junk", () => {
  const plan = {
    lines: [
      { vistaId: "1", vistaName: "One", staff: { userId: "u1", fullName: "One" }, cash: 100, card: 5, creditCard: 5, paytm: 0 },
      { vistaId: "2", vistaName: "Two", staff: null, cash: 0, card: 0, creditCard: 0, paytm: 0 },
    ],
  } as unknown as Parameters<typeof reportLines>[0];
  const saved = reportLines(plan);
  assert.equal(saved.length, 1);
  assert.deepEqual(linesOf(JSON.parse(JSON.stringify(saved))), saved);
  assert.deepEqual(linesOf([null, 3, { vistaName: "x" }, { vistaId: "9", cash: "bad" }]), [
    { vistaId: "9", vistaName: "9", userId: null, cash: 0, card: 0, creditCard: 0, paytm: 0 },
  ]);
  assert.deepEqual(linesOf("nope"), []);
});
