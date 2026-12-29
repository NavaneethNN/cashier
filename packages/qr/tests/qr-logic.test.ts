// Pure QR ordering logic copied from Qros, with Qros's tests ported to node:test and KG additions.
import { test } from "node:test";
import assert from "node:assert/strict";
import { checkTransition, type QrCapabilities } from "../src/order-status";
import { priceLines } from "../src/pricing";
import { cleanDeliveries, cleanWindows, deliveryChoices, formatSeatLayout, isOrderable, normalizeSeat, parseSeatLayout, screenOrderLimit } from "../src/seats";
import { parseCart, reconcile, setNotes, setQuantity, totals } from "../src/cart";
import { orderPlace } from "../src/order-place";
import { normalizeClock, parseShowTimes } from "../src/show-times";

const none: QrCapabilities = { changes: false, cancels: false };

test("order transitions follow the lifecycle and what the role allows", () => {
  const staff = { ...none, changes: true };
  const lead = { changes: true, cancels: true };
  assert.equal(checkTransition("placed", "preparing", staff), null);
  assert.equal(checkTransition("preparing", "served", staff), null, "New, Preparing, Delivered");
  assert.equal(checkTransition("preparing", "ready", staff), null);
  assert.equal(checkTransition("ready", "served", staff), null);
  assert.equal(checkTransition("accepted", "served", staff), null, "older orders count as Preparing");
  assert.match(checkTransition("placed", "served", staff)!, /can't go from/);
  assert.match(checkTransition("placed", "ready", staff)!, /can't go from/);
  assert.match(checkTransition("preparing", "cancelled", staff)!, /can't cancel/);
  assert.equal(checkTransition("preparing", "cancelled", lead), null);
  assert.match(checkTransition("served", "cancelled", lead)!, /already/);
  assert.match(checkTransition("cancelled", "preparing", lead)!, /already/);
  assert.match(checkTransition("placed", "preparing", none)!, /only view/);
  assert.match(checkTransition("preparing", "served", none)!, /only view/);
  assert.match(checkTransition("placed", "cancelled", none)!, /can't cancel/);
});

test("lines are priced from the menu, not the guest", () => {
  const menu = new Map([
    ["a", { name: "Popcorn", pricePaise: 25000, isAvailable: true }],
    ["b", { name: "Coke", pricePaise: 12000, isAvailable: true }],
    ["c", { name: "Nachos", pricePaise: 18000, isAvailable: false }],
  ]);
  const r = priceLines(
    [
      { itemId: "a", quantity: 2, notes: "  extra butter " },
      { itemId: "b", quantity: 1 },
    ],
    menu,
  );
  assert.equal(r.subtotalPaise, 62000);
  assert.equal(r.lines[0]!.notes, "extra butter");
  assert.throws(() => priceLines([], menu), /empty/);
  assert.throws(() => priceLines([{ itemId: "c", quantity: 1 }], menu), /sold out/);
  assert.throws(() => priceLines([{ itemId: "x", quantity: 1 }], menu), /no longer/);
  assert.throws(() => priceLines([{ itemId: "a", quantity: 0 }], menu), /Quantity/);
  assert.throws(() => priceLines([{ itemId: "a", quantity: 21 }], menu), /Quantity/);
  assert.throws(() => priceLines([{ itemId: "a", quantity: 1.5 }], menu), /Quantity/);
  assert.throws(
    () =>
      priceLines(
        [
          { itemId: "a", quantity: 1 },
          { itemId: "a", quantity: 1 },
        ],
        menu,
      ),
    /twice/,
  );
});

test("seat layouts parse, round-trip and reject bad input", () => {
  const rows = parseSeatLayout("a-c:25, D:20\nE:20");
  assert.deepEqual(rows, [
    { row: "A", seats: 25 },
    { row: "B", seats: 25 },
    { row: "C", seats: 25 },
    { row: "D", seats: 20 },
    { row: "E", seats: 20 },
  ]);
  assert.equal(formatSeatLayout(rows), "A-C:25, D-E:20");
  assert.equal(formatSeatLayout(parseSeatLayout("A:10, C:10")), "A:10, C:10");
  for (const bad of ["", "A", "A:0", "A:61", "C-A:10", "A:10, A:12", "AB:10", "AAA:10", "CC-AA:10"]) assert.throws(() => parseSeatLayout(bad));
});

test("rows after Z are doubled letters, in hall order", () => {
  const rows = parseSeatLayout("Y-Z:31, AA-BB:31, CC:32, FF:5");
  const names = rows.map((r) => r.row);
  assert.deepEqual(names, ["Y", "Z", "AA", "BB", "CC", "FF"]);
  assert.equal(formatSeatLayout(rows), "Y-BB:31, CC:32, FF:5");
  const sorted = parseSeatLayout("Z:4, AA:4, A:4").map((r) => r.row);
  assert.deepEqual(sorted, ["A", "Z", "AA"]);
  assert.equal(normalizeSeat(rows, "aa 12"), "AA12");
  assert.equal(normalizeSeat(rows, "CC32"), "CC32");
  assert.equal(normalizeSeat(rows, "FF5"), "FF5");
  for (const bad of ["FF6", "DD1", "AB1", "A1", "CC33"]) assert.equal(normalizeSeat(rows, bad), null);
});

test("seats must exist in the layout", () => {
  const rows = parseSeatLayout("A-B:10");
  assert.equal(normalizeSeat(rows, "b 7"), "B7");
  assert.equal(normalizeSeat(rows, "A-10"), "A10");
  for (const bad of ["A11", "C1", "A0", "7", "AB1"]) assert.equal(normalizeSeat(rows, bad), null);
});

const at = (hhmm: string) => new Date(`2026-11-23T${hhmm}:00+05:30`);

test("ordering window and delivery choices follow the show times", () => {
  const show = { startsAt: at("18:30"), intervalAt: at("20:00"), endsAt: at("21:30"), isCancelled: false };
  assert.equal(isOrderable(show, at("17:59")), false);
  assert.deepEqual(deliveryChoices(show, at("18:00")), ["seat", "interval", "collect"]);
  assert.deepEqual(deliveryChoices(show, at("19:56")), ["seat", "collect"]);
  assert.deepEqual(deliveryChoices(show, at("21:21")), []);
  assert.deepEqual(deliveryChoices({ ...show, intervalAt: null }, at("19:00")), ["seat", "collect"]);
  assert.equal(isOrderable({ ...show, isCancelled: true }, at("19:00")), false);
});

test("windows and delivery choices come from Settings", () => {
  const show = { startsAt: at("18:30"), intervalAt: at("20:00"), endsAt: at("21:30"), isCancelled: false };
  const w = cleanWindows({ opensMin: 60, closesMin: 30, intervalCutoffMin: 15 });
  assert.equal(isOrderable(show, at("17:30"), w), true);
  assert.equal(isOrderable(show, at("21:01"), w), false);
  assert.deepEqual(deliveryChoices(show, at("19:50"), w, ["interval", "collect"]), ["collect"]);
  assert.deepEqual(deliveryChoices(show, at("19:40"), w, ["interval", "collect"]), ["interval", "collect"]);
  assert.deepEqual(cleanWindows({ opensMin: -1, closesMin: "10", intervalCutoffMin: 999 }), { opensMin: 30, closesMin: 10, intervalCutoffMin: 5 });
  assert.deepEqual(cleanWindows(null), { opensMin: 30, closesMin: 10, intervalCutoffMin: 5 });
  assert.deepEqual(cleanDeliveries(["collect", "x", "seat"]), ["seat", "collect"]);
  assert.deepEqual(cleanDeliveries("seat"), []);
});

test("cart quantity, notes, totals and reconcile", () => {
  let cart = setQuantity([], "a", 2);
  cart = setQuantity(cart, "b", 1);
  cart = setQuantity(cart, "a", 3);
  cart = setNotes(cart, "a", "less salt");
  assert.deepEqual(cart, [
    { itemId: "a", quantity: 3, notes: "less salt" },
    { itemId: "b", quantity: 1 },
  ]);
  assert.deepEqual(
    totals(
      cart,
      new Map([
        ["a", 8000],
        ["b", 4050],
      ]),
    ),
    { count: 4, subtotalPaise: 28050 },
  );
  assert.equal(setQuantity(cart, "b", 0).length, 1);
  assert.equal(setQuantity([], "a", 99)[0]!.quantity, 20);
  assert.deepEqual(reconcile(cart, new Set(["a"])), [{ itemId: "a", quantity: 3, notes: "less salt" }]);
});

test("stored carts are parsed defensively", () => {
  assert.deepEqual(parseCart(null), []);
  assert.deepEqual(parseCart("not json"), []);
  assert.deepEqual(parseCart('{"a":1}'), []);
  assert.deepEqual(parseCart('[{"itemId":"a","quantity":2},{"itemId":1},{"itemId":"b","quantity":-1}]'), [{ itemId: "a", quantity: 2, notes: undefined }]);
});

test("order place labels", () => {
  const base = { screenName: "Screen 2", seat: "F12", intervalAt: null };
  assert.deepEqual(orderPlace({ ...base, delivery: "seat" }), { where: "Screen 2 · Seat F12", when: "Deliver now" });
  assert.deepEqual(orderPlace({ ...base, delivery: "collect", seat: null }), { where: "Screen 2 · Collect at counter", when: null });
  assert.match(orderPlace({ ...base, delivery: "interval", intervalAt: new Date("2026-11-23T14:30:00Z") }).when!, /^At the interval \(8:00\s?pm\)$/i);
});

test("show times are typed on a business date, late shows roll past midnight", () => {
  const s = parseShowTimes("2026-12-26", { start: "18:30", interval: "20:05", end: "21:40" });
  assert.equal(s.startsAt.toISOString(), "2026-12-26T13:00:00.000Z");
  assert.equal(s.intervalAt!.toISOString(), "2026-12-26T14:35:00.000Z");
  assert.equal(s.endsAt.toISOString(), "2026-12-26T16:10:00.000Z");
  const late = parseShowTimes("2026-12-26", { start: "22:45", interval: "00:30", end: "1:50" });
  assert.equal(late.startsAt.toISOString(), "2026-12-26T17:15:00.000Z");
  assert.equal(late.intervalAt!.toISOString(), "2026-12-26T19:00:00.000Z");
  assert.equal(late.endsAt.toISOString(), "2026-12-26T20:20:00.000Z");
  const night = parseShowTimes("2026-12-26", { start: "01:00", interval: "", end: "03:30" });
  assert.equal(night.startsAt.toISOString(), "2026-12-26T19:30:00.000Z");
  assert.equal(night.intervalAt, null);
  assert.throws(() => parseShowTimes("2026-12-26", { start: "6pm", interval: "", end: "21:00" }), /start/);
  assert.throws(() => parseShowTimes("2026-12-26", { start: "10:00", interval: "", end: "17:00" }), /6 hours/);
  assert.throws(() => parseShowTimes("2026-12-26", { start: "18:00", interval: "22:00", end: "21:00" }), /between/);
  assert.equal(normalizeClock("9:05"), "09:05");
  assert.equal(normalizeClock("24:00"), null);
});

import { cleanPhone } from "../src/phone";

test("mobile numbers: 91 is the country code only in front of 10 more digits", () => {
  for (const typed of ["9123456789", "+91 91234 56789", "919123456789", "09123456789", "91234-56789", " 9123456789 "])
    assert.equal(cleanPhone(typed), "9123456789", typed);
  assert.equal(cleanPhone("98765 43210"), "9876543210");
  assert.equal(cleanPhone("  "), "");
  for (const bad of ["12345", "5123456789", "91234567890", "+1 9123456789", "abc", "0091234"]) assert.equal(cleanPhone(bad), null, bad);
});

import { cleanBlockedSeats, deliveriesNow, formatBlockedSeats, parseBlockedSeats } from "../src/seats";
import { itemLabel, lineKey } from "../src/pricing";
import { quantityOf } from "../src/cart";

test("seats not in use parse, round-trip, and must be in the layout", () => {
  const rows = parseSeatLayout("A-G:12");
  assert.deepEqual(parseBlockedSeats("g3-g5, F12, F12", rows), ["F12", "G3", "G4", "G5"]);
  assert.equal(formatBlockedSeats(["F12", "G3", "G4", "G5"]), "F12, G3-G5");
  assert.deepEqual(parseBlockedSeats("G3-5", rows), ["G3", "G4", "G5"]);
  assert.deepEqual(parseBlockedSeats("", rows), []);
  for (const bad of ["H1", "A13", "F", "G5-G3", "F1-G2"]) assert.throws(() => parseBlockedSeats(bad, rows), bad);
  const big = parseSeatLayout("Z:10, AA-CC:32");
  assert.deepEqual(parseBlockedSeats("cc26, AA3-AA4, Z9", big), ["Z9", "AA3", "AA4", "CC26"]);
  assert.equal(formatBlockedSeats(["Z9", "AA3", "AA4", "CC26"]), "Z9, AA3-AA4, CC26");
  assert.deepEqual(cleanBlockedSeats(["CC26", "DD1", "CC33"], big), ["CC26"]);
  // A row taken out of the layout takes its blocked seats along.
  assert.deepEqual(cleanBlockedSeats(["F12", "Z1", 4, "f1"], rows), ["F12"]);
});

test("interval delivery needs show times", () => {
  assert.deepEqual(deliveriesNow(["seat", "interval", "collect"], false), ["seat", "collect"]);
  assert.deepEqual(deliveriesNow(["interval"], true), ["interval"]);
});

test("sizes have their own price and cart line, and one must be picked", () => {
  const sizes = [
    { id: "r", name: "Regular", pricePaise: 15000 },
    { id: "l", name: "Large", pricePaise: 25000 },
  ];
  const menu = new Map([
    ["p", { name: "Popcorn", pricePaise: 15000, isAvailable: true, sizes }],
    ["c", { name: "Coke", pricePaise: 9000, isAvailable: true }],
  ]);
  const r = priceLines(
    [
      { itemId: "p", sizeId: "l", quantity: 2 },
      { itemId: "p", sizeId: "r", quantity: 1 },
      { itemId: "c", quantity: 1 },
    ],
    menu,
  );
  assert.equal(r.subtotalPaise, 74000);
  assert.deepEqual(
    r.lines.map((l) => itemLabel(l.name, l.sizeName)),
    ["Popcorn (Large)", "Popcorn (Regular)", "Coke"],
  );
  assert.throws(() => priceLines([{ itemId: "p", quantity: 1 }], menu), /sizes/);
  assert.throws(() => priceLines([{ itemId: "p", sizeId: "gone", quantity: 1 }], menu), /sizes/);
  assert.throws(() => priceLines([{ itemId: "c", sizeId: "l", quantity: 1 }], menu), /sizes/);
  assert.throws(
    () =>
      priceLines(
        [
          { itemId: "p", sizeId: "l", quantity: 1 },
          { itemId: "p", sizeId: "l", quantity: 1 },
        ],
        menu,
      ),
    /twice/,
  );
  const large = lineKey({ itemId: "p", sizeId: "l" });
  let cart = setQuantity([], large, 2);
  cart = setQuantity(cart, "c", 1);
  assert.deepEqual(cart, [
    { itemId: "p", sizeId: "l", quantity: 2 },
    { itemId: "c", quantity: 1 },
  ]);
  assert.equal(quantityOf(cart, large), 2);
  assert.equal(
    totals(
      cart,
      new Map([
        [large, 25000],
        ["c", 9000],
      ]),
    ).subtotalPaise,
    59000,
  );
  // The size was taken off the menu.
  assert.deepEqual(reconcile(cart, new Set(["c"])), [{ itemId: "c", quantity: 1 }]);
  assert.equal(parseCart(JSON.stringify(cart))[0]!.sizeId, "l");
});

test("screenOrderLimit: two orders per seat per window, never fewer than 150", () => {
  assert.equal(screenOrderLimit([]), 150);
  assert.equal(
    screenOrderLimit([
      { row: "A", seats: 20 },
      { row: "B", seats: 20 },
    ]),
    150,
  );
  assert.equal(screenOrderLimit(Array.from({ length: 20 }, (_, i) => ({ row: String.fromCharCode(65 + i), seats: 20 }))), 800);
  assert.equal(
    screenOrderLimit([
      { row: "A", seats: -5 },
      { row: "B", seats: 100 },
    ]),
    200,
  );
});
