import { test } from "node:test";
import assert from "node:assert/strict";
import {
  amountText,
  cashTotal,
  COINS,
  declarationText,
  editRequestMessage,
  formatRupees,
  formatRupeesShort,
  outcome,
  parseAmount,
  parseCount,
  parseDeclaration,
  parseOptionalAmount,
  reconcile,
  summarize,
  youHave,
} from "../src/lib/cash";

const ok = (value: number) => ({ ok: true, value });

test("note counts: whole numbers, sums, blank is 0", () => {
  assert.deepEqual(parseCount(""), ok(0));
  assert.deepEqual(parseCount("12"), ok(12));
  assert.deepEqual(parseCount("10+5"), ok(15));
  assert.deepEqual(parseCount("10 + 5 - 3"), ok(12));
  assert.deepEqual(parseCount("+4"), ok(4));
  assert.equal(parseCount("2.5").ok, false);
  assert.equal(parseCount("-1").ok, false);
  assert.equal(parseCount("3-5").ok, false);
  assert.equal(parseCount("1++2").ok, false);
  assert.equal(parseCount("5+").ok, false);
  assert.equal(parseCount("abc").ok, false);
  assert.equal(parseCount("100001").ok, false);
});

test("amounts: exact paise without floating point", () => {
  assert.deepEqual(parseAmount(""), ok(0));
  assert.deepEqual(parseAmount("1500"), ok(150000));
  assert.deepEqual(parseAmount("1500.5"), ok(150050));
  assert.deepEqual(parseAmount("1500.05"), ok(150005));
  assert.deepEqual(parseAmount("0.1+0.2"), ok(30)); // 0.1 + 0.2 is 0.30000000000000004 in floats
  assert.deepEqual(parseAmount("1200+350"), ok(155000));
  assert.deepEqual(parseAmount("19.99+0.01"), ok(2000));
  assert.deepEqual(parseAmount("100-0.01"), ok(9999));
  assert.deepEqual(parseAmount("5."), ok(500));
  assert.equal(parseAmount("1.005").ok, false);
  assert.match((parseAmount("1.005") as { error: string }).error, /2 decimals/);
  assert.equal(parseAmount("-5").ok, false);
  assert.equal(parseAmount("5-10").ok, false);
  assert.equal(parseAmount("10000001").ok, false); // over ₹1 crore
  assert.deepEqual(parseAmount("10000000"), ok(1_000_000_000));
  assert.deepEqual(parseOptionalAmount(""), { ok: true, value: null });
  assert.deepEqual(parseOptionalAmount("0"), ok(0));
});

test("cash total = Σ denomination × count, coins in paise", () => {
  assert.equal(cashTotal({ 50000: 3, 20000: 1, 1000: 2, [COINS]: 3550 }), 150000 + 20000 + 2000 + 3550);
  assert.equal(cashTotal({}), 0);
});

test("formatting", () => {
  assert.equal(formatRupees(150000), "₹1,500.00");
  assert.equal(formatRupees(12345678), "₹1,23,456.78");
  assert.equal(formatRupees(-3000), "−₹30.00");
  assert.equal(formatRupeesShort(-3000), "₹30");
  assert.equal(formatRupeesShort(3050), "₹30.50");
  assert.equal(formatRupeesShort(5), "₹0.05");
  assert.equal(amountText(150050), "1500.5");
  assert.equal(amountText(150005), "1500.05");
  assert.equal(amountText(150000), "1500");
  assert.equal(amountText(null), "");
});

test("outcome: below zero short, above zero excess, exactly zero balanced", () => {
  assert.equal(outcome(-1), "short");
  assert.equal(outcome(1), "excess");
  assert.equal(outcome(0), "balanced");
});

test("summary sentences for every sign combination", () => {
  // The owner's examples.
  assert.equal(summarize(-3000, 3000), "₹30 short in cash, ₹30 excess in card. Overall: no shortage.");
  assert.equal(summarize(-3000, 0), "₹30 short in cash. Card balanced. Overall: ₹30 short.");
  assert.equal(summarize(5000, -2000), "₹50 excess in cash, ₹20 short in card. Overall: ₹30 excess.");
  assert.equal(summarize(0, 0), "Cash and card balanced.");
  // The rest.
  assert.equal(summarize(3000, 0), "₹30 excess in cash. Card balanced. Overall: ₹30 excess.");
  assert.equal(summarize(0, -2000), "Cash balanced. ₹20 short in card. Overall: ₹20 short.");
  assert.equal(summarize(0, 2000), "Cash balanced. ₹20 excess in card. Overall: ₹20 excess.");
  assert.equal(summarize(-1000, -2000), "₹10 short in cash, ₹20 short in card. Overall: ₹30 short.");
  assert.equal(summarize(1000, 2000), "₹10 excess in cash, ₹20 excess in card. Overall: ₹30 excess.");
  assert.equal(summarize(-5000, 2000), "₹50 short in cash, ₹20 excess in card. Overall: ₹30 short.");
  assert.equal(summarize(2000, -5000), "₹20 excess in cash, ₹50 short in card. Overall: ₹30 short.");
  // Paise.
  assert.equal(summarize(-1, 0), "₹0.01 short in cash. Card balanced. Overall: ₹0.01 short.");
  assert.equal(summarize(-3050, 50), "₹30.50 short in cash, ₹0.50 excess in card. Overall: ₹30 short.");
});

test("reconcile: diff = declared − expected", () => {
  const r = reconcile({ cash: 150000, card: 50000 }, { cash: 153000, card: 47000 });
  assert.equal(r.cashDiff, -3000);
  assert.equal(r.cardDiff, 3000);
  assert.equal(r.overall, 0);
  assert.equal(r.cash, "short");
  assert.equal(r.card, "excess");
  assert.equal(r.overallOutcome, "balanced");
  assert.equal(r.summary, "₹30 short in cash, ₹30 excess in card. Overall: no shortage.");
});

test("edit request message", () => {
  assert.equal(youHave(-3000), "you have ₹30 shortage");
  assert.equal(youHave(2050), "you have ₹20.50 excess");
  assert.equal(youHave(0), "you have no shortage");
  assert.equal(
    editRequestMessage(-3000),
    "An edit in cash denomination has been done. After the edits you have ₹30 shortage. Do you approve this?",
  );
});

test("declaration: parsed on the server, totals computed (never trusted)", () => {
  const r = parseDeclaration({ notes: { "50000": "3", "10000": "2+1", "1000": "" }, coins: "35.50", card: "1200+350" });
  assert.ok(r.ok);
  if (!r.ok) return;
  assert.equal(r.figures.cash, 150000 + 30000 + 3550);
  assert.equal(r.figures.card, 155000);
  assert.equal(r.figures.counts[1000], 0);
  assert.deepEqual(declarationText(r.figures), {
    notes: { "50000": "3", "20000": "", "10000": "3", "5000": "", "2000": "", "1000": "" },
    coins: "35.5",
    card: "1550",
  });
  const bad = parseDeclaration({ notes: { "50000": "1.5", "200000": "1" }, coins: "1.234", card: "-1" });
  assert.equal(bad.ok, false);
  if (bad.ok) return;
  assert.ok(bad.errors["note:50000"]);
  assert.ok(bad.errors.form); // ₹2000 is not an accepted note
  assert.ok(bad.errors.coins);
  assert.ok(bad.errors.card);
});

test("live totals while typing: invalid fields count as 0", async () => {
  const { liveTotals, isTotalsValid } = await import("../src/lib/cash");
  const v = { notes: { "50000": "2", "20000": "1.5", "1000": "3+2" }, coins: "12.50", card: "100+" };
  assert.deepEqual(liveTotals(v), { cash: 100000 + 5000 + 1250, coins: 1250, card: 0, change: 0, voucher: 0 });
  assert.equal(isTotalsValid(v), false);
  assert.equal(isTotalsValid({ notes: {}, coins: "", card: "" }), true);
});

test("change cash is part of the cash total and has its own field error", async () => {
  const { liveTotals } = await import("../src/lib/cash");
  const r = parseDeclaration({ notes: { "50000": "6" }, coins: "", card: "100", change: "2000" });
  assert.ok(r.ok);
  if (r.ok) {
    assert.equal(r.figures.change, 200000);
    assert.equal(r.figures.cash, 300000 + 200000);
    assert.equal(cashTotal(r.figures.counts), 300000);
  }
  const none = parseDeclaration({ notes: {}, coins: "", card: "" });
  assert.ok(none.ok && none.figures.change === 0);
  const bad = parseDeclaration({ notes: {}, coins: "", card: "", change: "12.345" });
  assert.ok(!bad.ok && "change" in bad.errors);
  assert.deepEqual(liveTotals({ notes: { "10000": "5" }, coins: "", card: "", change: "500" }), { cash: 100000, coins: 0, card: 0, change: 50000, voucher: 0 });
});

test("only Morning and Mid shifts give change cash; Evening receives it", async () => {
  const { canGiveChange, canReceiveChange, acceptanceText } = await import("../src/lib/change-cash");
  assert.ok(canGiveChange("MORNING") && canGiveChange("MID") && !canGiveChange("EVENING") && !canGiveChange(null));
  assert.ok(canReceiveChange("EVENING") && !canReceiveChange("MORNING") && !canReceiveChange("MID"));
  assert.match(acceptanceText("₹2,000.00", "Aron (ID 1007)"), /received ₹2,000\.00 change cash from Aron \(ID 1007\)\. I will return it/);
});
