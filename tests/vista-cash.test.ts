import { test } from "node:test";
import assert from "node:assert/strict";
import { handlesMoney, parseShiftSummary, ShiftSummaryError } from "../src/lib/vista-cash";
import type { CellValue, Grid } from "../src/lib/xls-read";

const HEAD: CellValue[] = ["txtUserName", "txtPayName", "txtAmountName"];
const block = (name: string): CellValue[] => [name, ...HEAD];

/** A small Cashier Shift Summary in the export's layout. */
function report(over: { rows?: CellValue[][]; period?: string } = {}): Grid[] {
  const rows: CellValue[][] = over.rows ?? [
    [`Report Date : ${over.period ?? "Thu, 10 Dec, 2026, 6:00 AM till Fri, 11 Dec, 2026, 6:00 AM"}`],
    block("Box Office - POS"),
    ["SUKANYA Saravanan (5656)", "Credit Card", 25446.93],
    [null, "Cash", 17594.76],
    ["Total : ", 43041.69],
    block("Concessions"),
    ["SWIGGY SWIGGY (2010)", "SWIGGY & ZOMATTO", 190],
    ["Total : ", 190],
    ["SANDHIYA SANDHIYA (6060)", "PAYTMEDCWL", 2570],
    [null, "Cash", 1900],
    [null, "Credit Card", 615],
    ["Total : ", 5085],
    ["PRATHI G 6067 (6067)", "Credit Card", 4090],
    [null, "Cash", 2125],
    ["Total : ", 6215],
    ["LOUNGE MORNING L (1010)", "Cash", 0],
    ["Total : ", 0],
    block("Web"),
    [" 10.10.12.1 (-32759)", "VIBEN ONLINE", 2084.7],
    ["Total : ", 2084.7],
    block("Total"),
    [" (All)", "Credit Card", 30151.93],
    [null, "Cash", 21619.76],
    [null, "PAYTMEDCWL", 2570],
    [null, "SWIGGY & ZOMATTO", 190],
    [null, "VIBEN ONLINE", 2084.7],
    ["Total : ", 56616.39],
    ["txtStamp", "Page -1 of 1"],
  ];
  return [{ name: "Sheet1", rows }];
}

test("shift summary: period, cash and card = Credit Card + PAYTMEDCWL, exact paise", () => {
  const r = parseShiftSummary(report());
  assert.equal(r.from, "2026-12-10");
  assert.equal(r.to, "2026-12-11");
  assert.equal(r.total, 5661639);
  const s = r.cashiers.find((c) => c.vistaId === "6060")!;
  assert.deepEqual([s.name, s.cash, s.creditCard, s.paytm, s.card], ["SANDHIYA SANDHIYA", 190000, 61500, 257000, 318500]);
  const b = r.cashiers.find((c) => c.vistaId === "5656")!;
  assert.deepEqual([b.cash, b.card, b.blocks], [1759476, 2544693, ["Box Office - POS"]]);
  // The Vista number repeated in the name is dropped.
  assert.equal(r.cashiers.find((c) => c.vistaId === "6067")!.name, "PRATHI G");
  // Web terminals (negative numbers) are left out.
  assert.equal(r.cashiers.some((c) => Number(c.vistaId) < 0), false);
});

test("shift summary: aggregator and voucher users hold no money; a zero-cash user does", () => {
  const r = parseShiftSummary(report());
  assert.equal(handlesMoney(r.cashiers.find((c) => c.vistaId === "2010")!), false);
  assert.deepEqual(r.cashiers.find((c) => c.vistaId === "2010")!.other, [{ type: "SWIGGY & ZOMATTO", amount: 19000 }]);
  assert.equal(handlesMoney(r.cashiers.find((c) => c.vistaId === "1010")!), true);
});

test("shift summary: a user's rows must add up to their total", () => {
  const g = report();
  g[0].rows[11] = ["Total : ", 5085.01];
  assert.throws(() => parseShiftSummary(g), (e) => e instanceof ShiftSummaryError && /SANDHIYA/.test(e.message));
});

test("shift summary: each payment type must match the Total section", () => {
  const g = report();
  // Sandhiya's own rows still add up, but no longer to the Total section's PAYTMEDCWL.
  const i = g[0].rows.findIndex((r) => r[0] === "SANDHIYA SANDHIYA (6060)");
  g[0].rows[i] = ["SANDHIYA SANDHIYA (6060)", "PAYTMEDCWL", 2571];
  g[0].rows[i + 3] = ["Total : ", 5086];
  assert.throws(() => parseShiftSummary(g), (e) => e instanceof ShiftSummaryError && /PAYTMEDCWL/.test(e.message));
});

test("shift summary: the same user in two blocks is added together", () => {
  const g = report();
  g[0].rows.splice(5, 0, ["SANDHIYA SANDHIYA (6060)", "Cash", 100], ["Total : ", 100]);
  const t = g[0].rows.findIndex((r) => r[0] === " (All)");
  g[0].rows[t + 1] = [null, "Cash", 21719.76];
  g[0].rows[t + 5] = ["Total : ", 56716.39];
  const s = parseShiftSummary(g).cashiers.find((c) => c.vistaId === "6060")!;
  assert.equal(s.cash, 200000);
  assert.deepEqual(s.blocks, ["Box Office - POS", "Concessions"]);
});

test("shift summary: other reports and unreadable periods are refused", () => {
  assert.throws(() => parseShiftSummary([{ name: "x", rows: [["Cost of Sales Report - Detail"]] }]), /not Vista's Cashier Shift Summary/);
  assert.throws(() => parseShiftSummary(report({ period: "yesterday till today" })), /could not be read/);
  const g = report();
  g[0].rows = g[0].rows.slice(0, g[0].rows.findIndex((r) => r[0] === "Total" && r[1] === "txtUserName"));
  assert.throws(() => parseShiftSummary(g), /Total section is missing/);
});

test("shift summary: amounts finer than a paisa are refused", () => {
  const g = report();
  g[0].rows[3] = [null, "Cash", 17594.765];
  assert.throws(() => parseShiftSummary(g), /rupees and paise/);
});

test("saved report: only staff who took cash or card must declare", async () => {
  const { reportLines, mustDeclare, linesOf, tookMoney } = await import("../src/lib/vista-cash");
  const line = (vistaId: string, userId: string | null, cash: number, card: number) => ({
    vistaId,
    vistaName: vistaId,
    staff: userId ? { userId, fullName: userId } : null,
    cash,
    card,
    creditCard: card,
    paytm: 0,
    other: [],
    previous: null,
    declared: null,
    action: "fill" as const,
  });
  const lines = reportLines({ lines: [line("1", "a", 100, 0), line("2", "b", 0, 0), line("3", null, 50, 50), line("4", "d", 0, -20)] });
  // Zero cash and card is left out; a refund (negative) still counts as taking money.
  assert.deepEqual(lines.map((l) => l.vistaId), ["1", "3", "4"]);
  assert.deepEqual([...mustDeclare(lines)].sort(), ["a", "d"]);
  assert.equal(tookMoney({ cash: 0, card: 0 }), false);
  // Read back from JSON: malformed entries are ignored.
  const back = linesOf(JSON.parse(JSON.stringify([...lines, { nope: 1 }, null])));
  assert.deepEqual(back, lines);
  assert.deepEqual(linesOf("x"), []);
});
