import { test } from "node:test";
import assert from "node:assert/strict";
import { type GuestOrderCard, HISTORY_MS } from "@kg/qr/guest-history";
import { historyPath, type KeptOrder, menuPath, parseHistory, trackerPath, withCards, withOrder } from "../src/lib/order-history";

/* The guest's order history on their phone: every order for 4 hours, then gone. */

const NOW = Date.parse("2026-12-31T14:00:00Z");
const MIN = 60_000;
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const kept = (n: number, minutesAgo: number, more: Partial<KeptOrder> = {}): KeptOrder => ({
  id: uuid(n),
  key: "k".repeat(24),
  number: n,
  token: "screen-1",
  test: null,
  at: NOW - minutesAgo * MIN,
  card: null,
  ...more,
});
const card = (n: number, minutesAgo: number, more: Partial<GuestOrderCard> = {}): GuestOrderCard => ({
  id: uuid(n),
  number: n,
  status: "placed",
  delivery: "seat",
  where: "Screen 1 · Seat F12",
  when: null,
  placedAt: new Date(NOW - minutesAgo * MIN).toISOString(),
  items: [{ name: "Popcorn", quantity: 1 }],
  paidPaise: 12000,
  refund: null,
  ...more,
});
const numbers = (list: KeptOrder[]) => list.map((o) => o.number);

test("orders come back as they were kept, newest first", () => {
  const list = [kept(2, 5, { card: card(2, 5), test: "pass" }), kept(1, 30)];
  assert.deepEqual(parseHistory(JSON.stringify(list), NOW), list);
  assert.deepEqual(numbers(parseHistory(JSON.stringify([...list].reverse()), NOW)), [2, 1]);
});

test("an order is there for 4 hours, then gone", () => {
  assert.equal(HISTORY_MS, 4 * 60 * MIN);
  const raw = JSON.stringify([kept(1, 0)]);
  assert.equal(parseHistory(raw, NOW + HISTORY_MS - 1).length, 1);
  assert.equal(parseHistory(raw, NOW + HISTORY_MS).length, 0);
});

test("anything unreadable is left out, and the rest stays", () => {
  for (const raw of [null, "", "{", "null", "7", '{"id":1}']) assert.deepEqual(parseHistory(raw, NOW), []);
  const bad = [null, 5, {}, kept(1, 1, { id: "../x" }), kept(2, 1, { key: "a b" }), kept(3, 1, { token: "a/b" }), { ...kept(4, 1), at: "now" }];
  assert.deepEqual(numbers(parseHistory(JSON.stringify([...bad, kept(5, 1)]), NOW)), [5]);
});

test("a card this version can't draw is asked for again, not shown", () => {
  const old = [{ ...card(1, 1), status: "flying" }, { ...card(1, 1), items: null }, { ...card(1, 1), placedAt: "soon" }, { number: 1 }];
  for (const c of old) assert.equal(parseHistory(JSON.stringify([{ ...kept(1, 1), card: c }]), NOW)[0]!.card, null);
});

test("told of the same order twice, it is kept once", () => {
  const list = withOrder([kept(1, 10)], kept(2, 0));
  assert.deepEqual(numbers(list), [2, 1]);
  assert.equal(withOrder(list, kept(2, 0)), list);
});

test("the server's answer updates the orders asked for, and only those", () => {
  const [a, b, c] = [kept(1, 30), kept(2, 20), kept(3, 0)];
  // The third was placed while the server was being asked about the first two; it no longer has the second.
  const list = withCards([c, b, a], [b, a], { now: NOW, orders: [card(1, 30, { status: "preparing" })] }, NOW);
  assert.deepEqual(numbers(list), [3, 1]);
  assert.equal(list[1]!.card?.status, "preparing");
  assert.equal(list[0]!.card, null);
});

test("a phone with a wrong clock still keeps an order for 4 hours", () => {
  // Two hours ahead of the server, an order placed an hour ago.
  const phone = NOW + 120 * MIN;
  const [o] = withCards([kept(1, 0, { at: phone })], [kept(1, 0)], { now: NOW, orders: [card(1, 60)] }, phone);
  assert.equal(phone - o!.at, 60 * MIN);
});

test("the links lead to the order, the history and the menu it came from", () => {
  assert.equal(trackerPath({ id: "i", key: "k" }), "/q/order/i?k=k");
  assert.equal(historyPath("t", null), "/q/t/orders");
  assert.equal(menuPath("t", "a+b"), "/q/t?test=a%2Bb");
});
