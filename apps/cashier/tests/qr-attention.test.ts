import { test } from "node:test";
import assert from "node:assert/strict";
import type { OrderPart, OrderView } from "@kg/qr/orders";
import { attentionFor } from "../src/lib/qr/attention";

const part = (partNo: number, sectionId: string, status: OrderPart["status"], more: Partial<OrderPart> = {}) =>
  ({ partNo, sectionId, status, pickedUpAt: null, ...more }) as OrderPart;
const order = (number: number, serveSectionId: string, parts: OrderPart[], more: Partial<OrderView> = {}) =>
  ({
    id: `o${number}`,
    number,
    status: "placed",
    workflow: "parts",
    delivery: "seat",
    seat: "F7",
    screenName: "Screen 2",
    serveSectionId,
    serveSectionName: serveSectionId,
    guestName: "Guest",
    notes: null,
    items: [],
    events: [],
    parts,
    ...more,
  }) as OrderView;
const options = { pickupStep: true, hideGuest: true };
const show = (orders: OrderView[], sections: string[] | null) => attentionFor(orders, sections, options).map((a) => `${a.kind} #${a.number} ${a.place}`);

test("a person hears only of new orders in their sections", () => {
  const orders = [
    order(2, "gold", [part(1, "gold", "placed")]),
    order(1, "lobby", [part(1, "lobby", "placed")]),
    order(3, "lobby", [part(1, "lobby", "preparing")], { status: "preparing" }),
  ];
  assert.deepEqual(show(orders, ["lobby"]), ["new #1 Screen 2 · Seat F7"]);
  assert.deepEqual(show(orders, ["lobby", "gold"]), ["new #1 Screen 2 · Seat F7", "new #2 Screen 2 · Seat F7"]);
  assert.deepEqual(show(orders, null).length, 2);
  assert.deepEqual(show(orders, []), []);
});

test("another section's request hides the guest, and is called for pick up when made", () => {
  const asked = order(5, "ground", [part(1, "ground", "preparing"), part(2, "lobby", "placed")], { status: "preparing" });
  assert.deepEqual(show([asked], ["lobby"]), ["new #5 From ground"]);
  const made = order(5, "ground", [part(1, "ground", "ready"), part(2, "lobby", "ready")], { status: "preparing" });
  assert.deepEqual(show([made], ["ground"]), ["ready #5 Screen 2 · Seat F7"]);
  assert.deepEqual(show([made], ["lobby"]), []);
  // Someone in both sections hears of each order once.
  assert.equal(
    new Set(attentionFor([asked, made], ["lobby", "ground"], options).map((a) => a.key)).size,
    attentionFor([asked, made], ["lobby", "ground"], options).length,
  );
});
