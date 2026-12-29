import { test } from "node:test";
import assert from "node:assert/strict";
import type { OrderEvent, OrderView } from "@kg/qr/orders";
import { acceptedOf, asRequest, destination, forFloor, timeline } from "../src/lib/qr/order-view";

const at = (min: number) => new Date(Date.UTC(2026, 11, 27, 10, min));
const event = (min: number, to: OrderEvent["to"], by: string | null, partNo: number | null = null): OrderEvent => ({ at: at(min), to, by, partNo, note: null });
const order = (events: OrderEvent[], more: Partial<OrderView> = {}) =>
  ({
    delivery: "seat",
    seat: "F12",
    screenName: "Screen 3",
    serveSectionName: "Lobby",
    guestName: "Guest",
    notes: null,
    parts: [
      { partNo: 1, sectionId: "l" },
      { partNo: 2, sectionId: "k" },
    ],
    events,
    ...more,
  }) as OrderView;

test("a section's step that also moved the whole order shows once", () => {
  const o = order([
    event(0, "placed", null),
    event(1, "preparing", "Asha", 2),
    event(1, "preparing", "Asha"),
    event(3, "preparing", "Ravi", 1),
    event(5, "ready", "Asha", 2),
    event(8, "served", "Ravi"),
  ]);
  assert.deepEqual(
    timeline(o, { l: "Lobby", k: "Kitchen" }).map((e) => `${e.title} / ${e.by}`),
    ["Order placed / Guest", "Kitchen: Accepted, preparing / Asha", "Lobby: Accepted, preparing / Ravi", "Kitchen: Ready / Asha", "Delivered / Ravi"],
  );
  assert.equal(acceptedOf(o)?.by, "Asha");
  assert.equal(acceptedOf(o, [1])?.by, "Ravi", "a section's own card names who accepted there");
});

test("where a card says the order goes", () => {
  assert.deepEqual(destination(order([])), { label: "Screen 3 · Seat", big: "F12" });
  assert.deepEqual(destination(order([], { delivery: "collect", seat: null })), { label: "Screen 3 · Collect at", big: "Lobby counter" });
});

test("a request to another section carries its items only, and nothing about the guest", () => {
  const items = [
    { id: "1", name: "Popcorn", pricePaise: 100, quantity: 1, notes: null, prepSectionId: "l", partNo: 1 },
    { id: "2", name: "Pizza", pricePaise: 200, quantity: 1, notes: "no onion", prepSectionId: "k", partNo: 2 },
  ];
  const r = asRequest(
    order([event(0, "placed", null)], {
      items,
      guestPhone: "9876543210",
      subtotalPaise: 300,
      discountPaise: 0,
      notes: "Call Guest at F12",
      razorpayPaymentId: "pay_1",
      refund: { paise: 100, given: false },
      cancelReason: "Guest left F12",
    }),
    [2],
  );
  assert.equal(r.notes, "The guest left a note. Ask Lobby.");
  assert.deepEqual([r.refund, r.razorpayPaymentId], [null, null]);
  assert.deepEqual(
    r.items.map((i) => [i.name, i.notes, i.pricePaise]),
    [["Pizza", "no onion", 0]],
  );
  assert.doesNotMatch(JSON.stringify(r), /Guest"|F12|98765|Screen 3|Popcorn/);
  assert.deepEqual(destination(r), { label: "From", big: "Lobby" });
});

test("the floor's screen never gets the guest's number or the payment id", () => {
  const o = forFloor(order([], { guestPhone: "9876543210", razorpayPaymentId: "pay_1" }));
  assert.deepEqual([o.guestPhone, o.razorpayPaymentId, o.guestName], [null, null, "Guest"]);
});
