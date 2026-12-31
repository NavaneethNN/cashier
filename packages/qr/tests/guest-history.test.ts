import { test } from "node:test";
import assert from "node:assert/strict";
import { guestCard, stillOpen } from "../src/guest-history";
import type { OrderView } from "../src/orders";

const order = {
  id: "o1",
  number: 7,
  status: "ready",
  delivery: "seat",
  seat: "F12",
  screenName: "Screen 1",
  show: null,
  guestName: "Asha",
  guestPhone: "+919876543210",
  notes: "No ice",
  createdAt: new Date("2026-12-31T14:00:00Z"),
  subtotalPaise: 50000,
  discountPaise: 5000,
  items: [{ name: "Popcorn (Large)", quantity: 2, notes: "extra butter", pricePaise: 25000 }],
  parts: [],
  refund: { paise: 45000, given: false, givenBy: "Ravi" },
} as unknown as OrderView;

test("a guest's card has what they ordered and paid, and nothing private", () => {
  const card = guestCard(order);
  assert.deepEqual(card.items, [{ name: "Popcorn (Large)", quantity: 2 }]);
  assert.equal(card.paidPaise, 45000);
  assert.equal(card.when, null);
  assert.match(card.where, /Screen 1.*F12/);
  assert.deepEqual(card.refund, { paise: 45000, given: false });
  assert.doesNotMatch(JSON.stringify(card), /Asha|98765|Ravi|No ice|butter/);
});

test("an order is open until it is delivered or cancelled and its cash is given back", () => {
  const refund = (given: boolean) => ({ paise: 100, given });
  for (const status of ["placed", "accepted", "preparing", "ready"] as const) assert.equal(stillOpen({ status, refund: null }), true, status);
  assert.equal(stillOpen({ status: "served", refund: null }), false);
  assert.equal(stillOpen({ status: "cancelled", refund: refund(false) }), true);
  assert.equal(stillOpen({ status: "cancelled", refund: refund(true) }), false);
  assert.equal(stillOpen({ status: "cancelled", refund: null }), false);
});
