import { test } from "node:test";
import assert from "node:assert/strict";
import type { BatchRun } from "@kg/qr/batches";
import type { OrderLine, OrderPart, OrderView } from "@kg/qr/orders";
import { attentionFor, boardBatches, floorCards } from "../src/lib/qr/attention";
import { groupKot, kotLines, staffKot } from "../src/lib/qr/batch-kot";
import { PAPER_COLUMNS } from "../src/lib/qr/ticket";

const at = (hhmm: string) => new Date(`2026-12-29T${hhmm}:00+05:30`);
const part = (partNo: number, sectionId: string, status: OrderPart["status"] = "placed") =>
  ({ partNo, sectionId, status, printedAt: null, pickedUpAt: null }) as OrderPart;
const line = (name: string, quantity: number, partNo = 1, notes: string | null = null) =>
  ({ id: `${name}-${partNo}-${quantity}`, name, quantity, notes, partNo, pricePaise: 100, prepSectionId: null }) as OrderLine;
const order = (number: number, hhmm: string, items: OrderLine[], parts: OrderPart[], more: Partial<OrderView> = {}) =>
  ({
    id: `o${number}`,
    number,
    status: "placed",
    workflow: "parts",
    delivery: "seat",
    seat: `F${number}`,
    screenName: "Screen 3",
    serveSectionId: "lobby",
    serveSectionName: "Lobby",
    intervalAt: null,
    guestName: "Guest",
    notes: null,
    paid: true,
    createdAt: at(hhmm),
    items,
    parts,
    events: [],
    ...more,
  }) as OrderView;
const options = { pickupStep: true, hideGuest: true };
const names = { lobby: "Lobby", ground: "Ground Floor" };
const meta = { mode: "interval" as const, section: "Lobby", from: "8:00 pm", to: "8:20 pm" };

// Four orders with a paneer sandwich each, plus popcorn and coke; one for Ground Floor's seat, one to collect.
const orders = [
  order(14, "20:09", [line("Paneer sandwich", 1), line("Coke", 2)], [part(1, "lobby")]),
  order(11, "20:01", [line("Paneer sandwich", 1, 1, "no onion"), line("Popcorn (Large)", 1)], [part(1, "lobby")]),
  order(12, "20:03", [line("Paneer sandwich", 1)], [part(1, "lobby")], { delivery: "collect", seat: null }),
  order(13, "20:05", [line("Popcorn (Large)", 2, 1), line("Paneer sandwich", 1, 2)], [part(1, "ground"), part(2, "lobby")], {
    serveSectionId: "ground",
    serveSectionName: "Ground Floor",
    seat: "D4",
  }),
];
const lobbyCards = floorCards(orders, "lobby", options);

test("the staff KOT lists the orders in the order they arrived, with their seats", () => {
  const k = staffKot(lobbyCards, meta, names);
  assert.deepEqual(
    k.orders.map((o) => [o.number, o.target]),
    [
      [11, "SEAT F11"],
      [12, "COLLECT"],
      [13, "FOR GROUND FLOOR"],
      [14, "SEAT F14"],
    ],
  );
  assert.deepEqual(
    k.orders[0]!.items.map((i) => `${i.quantity} x ${i.name}${i.notes ? ` (${i.notes})` : ""}`),
    ["1 x Paneer sandwich (no onion)", "1 x Popcorn (Large)"],
  );
  // Made for Ground Floor: only what the Lobby makes, without the guest.
  assert.deepEqual(
    k.orders[2]!.items.map((i) => i.name),
    ["Paneer sandwich"],
  );
  assert.equal(k.orders[2]!.screen, "");
});

test("the group KOT adds up each item across the orders, popcorn and drinks included", () => {
  const k = groupKot(lobbyCards, meta);
  assert.deepEqual(
    k.items.map((i) => `${i.quantity} x ${i.name}`),
    ["4 x Paneer sandwich", "2 x Coke", "1 x Popcorn (Large)"],
  );
  assert.deepEqual(k.items[0]!.notes, [{ text: "no onion", number: 11, quantity: 1 }]);
  assert.equal(k.orderCount, 4);
  assert.equal(k.itemCount, 7);
  // Ground Floor's own popcorn is on Ground Floor's group KOT, not the Lobby's.
  const ground = groupKot(floorCards(orders, "ground", options), { ...meta, section: "Ground Floor" });
  assert.deepEqual(
    ground.items.map((i) => `${i.quantity} x ${i.name}`),
    ["2 x Popcorn (Large)"],
  );
});

test("on the delivering section's staff KOT, items made elsewhere say where to fetch them", () => {
  const ground = staffKot(floorCards(orders, "ground", options), meta, names);
  assert.deepEqual(
    ground.orders[0]!.items.map((i) => [i.name, i.madeIn]),
    [
      ["Popcorn (Large)", null],
      ["Paneer sandwich", "Lobby"],
    ],
  );
});

test("cancelled items are left off both KOTs, and a fully cancelled order with them", () => {
  const cancelled = [...orders, order(15, "20:10", [line("Veg puff", 3)], [part(1, "lobby", "cancelled")], { status: "cancelled" })];
  const cards = floorCards(cancelled, "lobby", options);
  assert.equal(
    staffKot(cards, meta, names).orders.some((o) => o.number === 15),
    false,
  );
  assert.equal(
    groupKot(cards, meta).items.some((i) => i.name === "Veg puff"),
    false,
  );
});

test("both KOTs fit the paper and keep their titles", () => {
  for (const paper of ["58mm", "80mm"] as const) {
    for (const k of [staffKot(lobbyCards, meta, names), groupKot(lobbyCards, meta)]) {
      const lines = kotLines(k, paper);
      for (const l of lines) assert.ok(l.text.length <= (l.large ? Math.floor(PAPER_COLUMNS[paper] / 2) : PAPER_COLUMNS[paper]), `${paper}: ${l.text}`);
      assert.ok(lines.every((l) => /^[\x20-\x7e]*$/.test(l.text)));
    }
  }
  const text = (k: Parameters<typeof kotLines>[0]) => kotLines(k, "80mm").map((l) => l.text);
  assert.ok(text(staffKot(lobbyCards, meta, names)).includes("INTERVAL KOT"));
  assert.ok(text(groupKot(lobbyCards, meta)).some((t) => t.includes("4 x Paneer sandwich")));
  assert.ok(text({ ...staffKot(lobbyCards, meta, names), mode: "timer" }).includes("TIMER KOT"));
});

const run = (more: Partial<BatchRun> = {}): BatchRun => ({
  id: "r1",
  sectionId: "lobby",
  mode: "interval",
  minutes: 20,
  startedAt: at("20:00"),
  endsAt: at("20:20"),
  stoppedAt: null,
  ...more,
});
const late = order(20, "20:25", [line("Coke", 1)], [part(1, "lobby")]);

test("during Interval Mode the section's orders don't ring one by one; the closed group counts once", () => {
  const open = [...orders, late];
  const during = attentionFor(orders, ["lobby"], options, { runs: [run()], now: at("20:10") });
  assert.deepEqual(
    during.map((a) => a.kind),
    [],
  );
  const closed = attentionFor(open, ["lobby"], options, { runs: [run()], now: at("20:26") });
  assert.deepEqual(
    closed.map((a) => [a.kind, a.number]),
    [
      ["batch", 4],
      ["new", 20],
    ],
  );
  // Another section's orders, and orders outside the mode, ring as before.
  const groundOnly = attentionFor(orders, ["ground"], options, { runs: [run()], now: at("20:10") });
  assert.deepEqual(
    groundOnly.map((a) => `${a.kind} #${a.number}`),
    ["new #13"],
  );
});

test("the board keeps grouped orders apart from the rest, and an order arriving late rings the group again", () => {
  const { batches, rest } = boardBatches([...orders, late], "lobby", options, { runs: [run()], now: at("20:26") });
  assert.deepEqual(
    rest.map((c) => c.order.number),
    [20],
  );
  assert.deepEqual(
    batches[0]!.cards.map((c) => c.order.number),
    [11, 12, 13, 14],
  );
  assert.equal(batches[0]!.state, "ready");
  const before = attentionFor(orders, ["lobby"], options, { runs: [run()], now: at("20:26") })[0]!.key;
  const more = [...orders, order(16, "20:19", [line("Coke", 1)], [part(1, "lobby")])];
  assert.notEqual(attentionFor(more, ["lobby"], options, { runs: [run()], now: at("20:26") })[0]!.key, before);
  // Accepted together: nothing waits, nothing rings.
  const accepted = orders.map((o) => ({ ...o, status: "preparing", parts: o.parts.map((p) => ({ ...p, status: "preparing" })) }) as OrderView);
  assert.deepEqual(attentionFor(accepted, ["lobby"], options, { runs: [run()], now: at("20:26") }), []);
});

test("the office sees each section's groups, and grouped orders aren't shown twice", () => {
  const { batches, rest } = boardBatches([...orders, late], null, options, { runs: [run()], now: at("20:26") });
  assert.deepEqual(
    batches.map((b) => b.sectionId),
    ["lobby"],
  );
  assert.deepEqual(
    rest.map((c) => c.order.number),
    [20],
  );
});

test("without any mode on, the screen is as it was", () => {
  const plain = boardBatches(orders, "lobby", options, { runs: [], now: at("20:26") });
  assert.deepEqual(plain.batches, []);
  assert.equal(plain.rest.length, lobbyCards.length);
  assert.deepEqual(attentionFor(orders, ["lobby"], options), attentionFor(orders, ["lobby"], options, { runs: [], now: at("20:26") }));
});

test("timer groups are announced oldest first, each with how many orders wait", () => {
  const timer: BatchRun = { id: "t", sectionId: "lobby", mode: "timer", minutes: 3, startedAt: at("20:00"), endsAt: at("23:59"), stoppedAt: null };
  const make = (n: number, hhmm: string) => order(n, hhmm, [line("Coke", 1)], [part(1, "lobby")]);
  const list = attentionFor([make(1, "20:01"), make(2, "20:02"), make(3, "20:04"), make(4, "20:07")], ["lobby"], options, { runs: [timer], now: at("20:07") });
  assert.deepEqual(
    list.map((a) => [a.kind, a.number]),
    [
      ["batch", 2],
      ["batch", 1],
    ],
  );
});
