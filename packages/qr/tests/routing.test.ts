import { test } from "node:test";
import assert from "node:assert/strict";
import type { OrderStatus } from "../src/order-status";
import { checkRowSections, cleanRowSections, combinedStatus, counterCards, kitchenCards, routeItem, servingSection, splitParts, type Workflow } from "../src/routing";
import { parseSeatLayout } from "../src/seats";

const [GROUND, LOBBY, LOUNGE, KITCHEN] = ["ground", "lobby", "lounge", "kitchen"];
const order = [GROUND, KITCHEN, LOBBY, LOUNGE];
const active = new Set(order);
// Screen 3: rows D to P go to the Lobby, Q to T to the Lounge, the rest to Ground Floor.
const screen3 = { rowSections: [{ from: "D", to: "P", sectionId: LOBBY }, { from: "Q", to: "T", sectionId: LOUNGE }], serveSectionId: GROUND };

test("the guest's row decides the serving section", () => {
  const at = (seat: string | null) => servingSection(screen3, seat, active);
  assert.equal(at("C9"), GROUND);
  assert.equal(at("D1"), LOBBY);
  assert.equal(at("P20"), LOBBY);
  assert.equal(at("Q1"), LOUNGE);
  assert.equal(at("U1"), GROUND);
  assert.equal(at(null), GROUND, "collected at the counter: the screen's main section");
  // A section switched off: its rows go to the main one.
  assert.equal(servingSection(screen3, "D1", new Set([GROUND, LOUNGE])), GROUND);
  assert.equal(servingSection({ rowSections: [], serveSectionId: null }, "D1", active), null);
});

test("an item goes to the serving section when it makes it, else to one that does", () => {
  assert.equal(routeItem([], LOBBY, GROUND, order), LOBBY, "made everywhere");
  assert.equal(routeItem([KITCHEN], LOBBY, GROUND, order), KITCHEN, "made in one place only");
  assert.equal(routeItem([GROUND, LOBBY], LOBBY, GROUND, order), LOBBY);
  assert.equal(routeItem([GROUND, LOUNGE], LOBBY, GROUND, order), GROUND, "the screen's main section makes it");
  assert.equal(routeItem([LOUNGE, KITCHEN], LOBBY, GROUND, order), KITCHEN, "the first that makes it");
  assert.equal(routeItem(["closed"], LOBBY, GROUND, order), LOBBY, "its section is no longer in use");
  assert.equal(routeItem([], null, null, order), null);
});

test("row ranges are checked against the screen's rows", () => {
  const rows = parseSeatLayout("A-P:20");
  assert.deepEqual(checkRowSections([{ from: "J", to: "P", sectionId: LOUNGE }, { from: "D", to: "H", sectionId: LOBBY }], rows).map((r) => r.from), ["D", "J"]);
  assert.throws(() => checkRowSections([{ from: "D", to: "Q", sectionId: LOBBY }], rows), /no row Q/);
  assert.throws(() => checkRowSections([{ from: "H", to: "D", sectionId: LOBBY }], rows), /backwards/);
  assert.throws(() => checkRowSections([{ from: "D", to: "H", sectionId: LOBBY }, { from: "H", to: "J", sectionId: LOUNGE }], rows), /two ranges/);
  assert.throws(() => checkRowSections([{ from: "D", to: "H", sectionId: "" }], rows), /pick the section/);
  assert.deepEqual(cleanRowSections([{ from: "D", to: "H", sectionId: "x" }, { from: "d", to: "H", sectionId: "x" }, null, { from: "H", to: "D", sectionId: "x" }]), [{ from: "D", to: "H", sectionId: "x" }]);
  assert.deepEqual(cleanRowSections("x"), []);
});

test("an order is split into one part per section, the serving section first", () => {
  const { lines, parts } = splitParts([{ n: 1, sectionId: KITCHEN }, { n: 2, sectionId: LOBBY }, { n: 3, sectionId: KITCHEN }], LOBBY);
  assert.deepEqual(parts, [{ partNo: 1, sectionId: LOBBY }, { partNo: 2, sectionId: KITCHEN }]);
  assert.deepEqual(lines.map((l) => l.partNo), [2, 1, 2]);
  assert.deepEqual(splitParts([{ sectionId: null }], null).parts, [{ partNo: 1, sectionId: null }]);
});

test("the order's status follows its parts", () => {
  const cases: [OrderStatus[], OrderStatus][] = [
    [["placed", "placed"], "placed"],
    [["accepted", "placed"], "accepted"],
    [["ready", "placed"], "preparing"],
    [["served", "preparing"], "preparing"],
    [["ready", "ready"], "ready"],
    [["served", "ready"], "ready"],
    [["served", "served"], "served"],
    [["cancelled", "cancelled"], "cancelled"],
    [["placed"], "placed"],
  ];
  for (const [parts, want] of cases) assert.equal(combinedStatus(parts), want, parts.join("+"));
});

const made = (workflow: Workflow, statuses: OrderStatus[], sections = [LOBBY, KITCHEN]) => ({
  workflow,
  serveSectionId: LOBBY,
  status: combinedStatus(statuses),
  parts: statuses.map((status, i) => ({ partNo: i + 1, sectionId: sections[i] ?? null, status })),
});
const cards = (list: { partNo: number | null; status: OrderStatus }[]) => list.map((c) => `${c.partNo ?? "whole"}:${c.status}`);

test("each section's kitchen display shows only its part", () => {
  const o = made("parts", ["ready", "placed"]);
  assert.deepEqual(cards(kitchenCards([o], KITCHEN)), ["2:placed"]);
  assert.deepEqual(cards(kitchenCards([o], LOBBY)), ["1:ready"]);
  assert.deepEqual(cards(kitchenCards([o], LOUNGE)), []);
  assert.deepEqual(cards(kitchenCards([o], null)), ["1:ready", "2:placed"]);
  // One status for the whole order: each section still sees only its own items.
  const single = made("single", ["placed", "placed"]);
  assert.deepEqual(cards(kitchenCards([single], KITCHEN)), ["2:placed"]);
  assert.deepEqual(cards(kitchenCards([single], null)), ["whole:placed"]);
  // Items with no section are on every display, so they are never lost.
  assert.deepEqual(cards(kitchenCards([made("parts", ["placed"], [])], LOUNGE)), ["whole:placed"]);
});

test("the serving section hands over the whole order, unless sections deliver separately", () => {
  assert.deepEqual(cards(counterCards([made("parts", ["ready", "ready"])], LOBBY)), ["whole:ready"]);
  assert.deepEqual(cards(counterCards([made("parts", ["ready", "ready"])], KITCHEN)), []);
  const separate = made("separate", ["served", "ready"]);
  assert.deepEqual(cards(counterCards([separate], KITCHEN)), ["2:ready"]);
  assert.deepEqual(cards(counterCards([separate], LOBBY)), [], "its part is already with the guest");
  assert.deepEqual(cards(counterCards([made("separate", ["ready"], [KITCHEN])], KITCHEN)), ["whole:ready"]);
});
