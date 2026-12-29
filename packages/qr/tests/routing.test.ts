import { test } from "node:test";
import assert from "node:assert/strict";
import type { OrderStatus } from "../src/order-status";
import {
  checkRowSections,
  cleanHandledBy,
  cleanRowSections,
  combinedStatus,
  type OrderCard,
  orderCards,
  ownSections,
  personOrderSections,
  roleOrderSections,
  routeItem,
  servingSection,
  splitParts,
  handlerOf,
  requestState,
  unfinishedParts,
  type Workflow,
} from "../src/routing";
import { parseSeatLayout } from "../src/seats";

const [GROUND, LOBBY, LOUNGE, KITCHEN] = ["ground", "lobby", "lounge", "kitchen"];
const order = [GROUND, KITCHEN, LOBBY, LOUNGE];
const active = new Set(order);
// Screen 3: rows D to P go to the Lobby, Q to T to the Lounge, the rest to Ground Floor.
const screen3 = {
  rowSections: [
    { from: "D", to: "P", sectionId: LOBBY },
    { from: "Q", to: "T", sectionId: LOUNGE },
  ],
  serveSectionId: GROUND,
};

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
  assert.deepEqual(
    checkRowSections(
      [
        { from: "J", to: "P", sectionId: LOUNGE },
        { from: "D", to: "H", sectionId: LOBBY },
      ],
      rows,
    ).map((r) => r.from),
    ["D", "J"],
  );
  assert.throws(() => checkRowSections([{ from: "D", to: "Q", sectionId: LOBBY }], rows), /no row Q/);
  assert.throws(() => checkRowSections([{ from: "H", to: "D", sectionId: LOBBY }], rows), /backwards/);
  assert.throws(
    () =>
      checkRowSections(
        [
          { from: "D", to: "H", sectionId: LOBBY },
          { from: "H", to: "J", sectionId: LOUNGE },
        ],
        rows,
      ),
    /two ranges/,
  );
  assert.throws(() => checkRowSections([{ from: "D", to: "H", sectionId: "" }], rows), /pick the section/);
  assert.deepEqual(
    cleanRowSections([{ from: "D", to: "H", sectionId: "x" }, { from: "d", to: "H", sectionId: "x" }, null, { from: "H", to: "D", sectionId: "x" }]),
    [{ from: "D", to: "H", sectionId: "x" }],
  );
  assert.deepEqual(cleanRowSections("x"), []);
});

test("an order is split into one part per section, the serving section first", () => {
  const { lines, parts } = splitParts(
    [
      { n: 1, sectionId: KITCHEN },
      { n: 2, sectionId: LOBBY },
      { n: 3, sectionId: KITCHEN },
    ],
    LOBBY,
  );
  assert.deepEqual(parts, [
    { partNo: 1, sectionId: LOBBY },
    { partNo: 2, sectionId: KITCHEN },
  ]);
  assert.deepEqual(
    lines.map((l) => l.partNo),
    [2, 1, 2],
  );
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

const made = (workflow: Workflow, statuses: OrderStatus[], sections = [LOBBY, KITCHEN], delivery: "seat" | "collect" = "seat") => ({
  workflow,
  delivery,
  serveSectionId: LOBBY as string | null,
  status: combinedStatus(statuses),
  parts: statuses.map((status, i) => ({ partNo: i + 1, sectionId: sections[i] ?? null, status })),
});
/** "whole|part : column : button : parts it moves". */
const cards = (o: ReturnType<typeof made>, section: string | null) =>
  orderCards([o], section).map((c: OrderCard<unknown>) => `${c.partNo ?? "whole"}:${c.stage}:${c.step}:${c.stepParts.join("+")}`);

test("one section: New, Preparing, Delivered", () => {
  const at = (s: OrderStatus) => cards(made("parts", [s]), LOBBY);
  assert.deepEqual(at("placed"), ["whole:new:accept:1"]);
  assert.deepEqual(at("preparing"), ["whole:making:deliver:1"]);
  assert.deepEqual(at("accepted"), ["whole:making:deliver:1"], "an older order");
  assert.deepEqual(at("served"), ["whole:done:null:"]);
  assert.deepEqual(at("cancelled"), ["whole:done:null:"]);
});

test("an order to collect is called before it is collected", () => {
  assert.deepEqual(cards(made("parts", ["preparing"], [LOBBY], "collect"), LOBBY), ["whole:making:call:1"]);
  assert.deepEqual(cards(made("parts", ["ready"], [LOBBY], "collect"), LOBBY), ["whole:making:deliver:1"]);
  assert.deepEqual(cards(made("parts", ["preparing", "preparing"], undefined, "collect"), LOBBY), ["whole:making:wait:"]);
  assert.deepEqual(cards(made("parts", ["preparing", "ready"], undefined, "collect"), LOBBY), ["whole:making:pickup:2"]);
});

test("parts: another section marks its part done, then the serving section delivers everything", () => {
  assert.deepEqual(cards(made("parts", ["placed", "placed"]), LOBBY), ["whole:new:accept:1"]);
  assert.deepEqual(cards(made("parts", ["placed", "placed"]), KITCHEN), ["2:new:accept:2"]);
  assert.deepEqual(cards(made("parts", ["placed", "placed"]), LOUNGE), []);
  assert.deepEqual(cards(made("parts", ["placed", "placed"]), null), ["whole:new:accept:1+2"], "each order once");
  const both = made("parts", ["preparing", "preparing"]);
  assert.deepEqual(cards(both, LOBBY), ["whole:making:wait:"]);
  assert.deepEqual(orderCards([both], LOBBY)[0]!.waitingOn, [KITCHEN]);
  assert.deepEqual(cards(both, KITCHEN), ["2:making:done:2"]);
  assert.deepEqual(cards(both, null), ["whole:making:done:2"], "from the office");
  const kitchenDone = made("parts", ["preparing", "ready"]);
  assert.deepEqual(cards(kitchenDone, LOBBY), ["whole:making:pickup:2"], "the Lobby fetches it");
  assert.deepEqual(
    orderCards([kitchenDone], LOBBY, false).map((c) => c.step),
    ["deliver"],
    "without the pick-up step",
  );
  const fetched = made("parts", ["ready", "ready"]);
  const o = { ...fetched, parts: fetched.parts.map((p) => ({ ...p, pickedUpAt: p.partNo === 2 ? new Date() : null })) };
  assert.deepEqual(cards(o, LOBBY), ["whole:making:deliver:1+2"]);
  assert.deepEqual(cards(o, KITCHEN), ["2:done:null:"], "gone from the Kitchen's screen");
  assert.deepEqual(cards(kitchenDone, KITCHEN), ["2:elsewhere:null:"]);
  assert.deepEqual(cards(made("parts", ["placed", "ready"]), LOBBY), ["whole:new:accept:1"]);
});

test("an order made entirely elsewhere is still delivered by the serving section", () => {
  assert.deepEqual(cards(made("parts", ["placed"], [KITCHEN]), LOBBY), ["whole:making:wait:"]);
  assert.deepEqual(cards(made("parts", ["preparing"], [KITCHEN]), KITCHEN), ["whole:making:done:1"]);
  assert.deepEqual(cards(made("parts", ["ready"], [KITCHEN]), LOBBY), ["whole:making:pickup:1"]);
});

test("with no serving section nobody waits for a section that can't be told", () => {
  const o = { ...made("parts", ["preparing", "preparing"]), serveSectionId: null };
  assert.deepEqual(cards(o, KITCHEN), ["whole:making:deliver:1+2"]);
  assert.deepEqual(unfinishedParts(o), []);
});

test("single: any section accepts the whole order, the serving section delivers it", () => {
  assert.deepEqual(cards(made("single", ["placed", "placed"]), KITCHEN), ["2:new:accept:1+2"]);
  assert.deepEqual(cards(made("single", ["placed"], [KITCHEN]), LOBBY), ["whole:new:accept:1"]);
  assert.deepEqual(cards(made("single", ["preparing", "preparing"]), KITCHEN), ["2:making:wait:"]);
  assert.deepEqual(cards(made("single", ["preparing", "preparing"]), LOBBY), ["whole:making:deliver:1+2"]);
});

test("separate: each section delivers its own part", () => {
  const o = made("separate", ["served", "preparing"]);
  assert.deepEqual(cards(o, KITCHEN), ["2:making:deliver:2"]);
  assert.deepEqual(cards(o, LOBBY), [], "its part is already with the guest");
  assert.deepEqual(cards(made("separate", ["placed", "preparing"]), null), ["1:new:accept:1", "2:making:deliver:2"]);
  assert.deepEqual(cards(made("separate", ["preparing"], [KITCHEN]), KITCHEN), ["whole:making:deliver:1"]);
});

test("items with no section are on every screen", () => {
  assert.deepEqual(cards(made("parts", ["placed"], []), LOUNGE), ["whole:new:accept:1"]);
});

test("a section can take orders for another one", () => {
  const via = cleanHandledBy({ [KITCHEN]: LOBBY, [LOUNGE]: "", bad: 3 });
  assert.deepEqual(via, { [KITCHEN]: LOBBY });
  assert.deepEqual(cleanHandledBy({ [KITCHEN]: LOBBY, [LOBBY]: LOUNGE }), { [LOBBY]: LOUNGE }, "no chains");
  assert.deepEqual([handlerOf(KITCHEN, via), handlerOf(LOUNGE, via), handlerOf(null, via)], [LOBBY, LOUNGE, null]);
  assert.equal(handlerOf(KITCHEN, via, new Set([KITCHEN])), KITCHEN, "a section no longer in use takes none");
});

test("requested items: sent, being made, ready, fetched", () => {
  const at = (status: OrderStatus, pickedUpAt: Date | null = null) => requestState({ partNo: 2, sectionId: KITCHEN, status, pickedUpAt });
  assert.deepEqual([at("placed"), at("preparing"), at("ready"), at("ready", new Date())], ["sent", "making", "ready", "fetched"]);
});

test("whose orders someone gets: their role's sections, else where they are today, none on a week off", () => {
  assert.deepEqual(ownSections(["lobby"], undefined), ["lobby"], "not on the roster");
  assert.deepEqual(ownSections(["lobby"], ["gold"]), ["lobby"], "placed elsewhere");
  assert.deepEqual(ownSections(["lobby"], []), [], "week off");
  assert.deepEqual([ownSections([], ["gold"]), ownSections([], undefined)], [["gold"], []]);
  assert.deepEqual(roleOrderSections({ qr_orders: "EDIT", qr_order_sections: ["lobby", "gold", "lobby", 3] }), ["gold", "lobby"]);
  assert.deepEqual([roleOrderSections({ qr_order_sections: ["lobby"] }), roleOrderSections({ qr_orders: "EDIT" }), roleOrderSections(null)], [[], [], []]);
});

test("a person's own order sections win over their role's", () => {
  const ofRole = { qr_orders: "EDIT", qr_order_sections: ["gold"] };
  assert.deepEqual(
    [personOrderSections(ofRole, null), personOrderSections(ofRole, { orderSections: ["lobby"] }), personOrderSections(ofRole, { orderSections: [] })],
    [["gold"], ["lobby"], []],
  );
  assert.deepEqual(personOrderSections(ofRole, { permissions: { cash: "READ" } }), ["gold"]);
});

// KG Cinemas Screen 3 as it really is: rows B to Z, then AA to FF.
test("rows after Z (AA to FF) keep hall order for serving sections", () => {
  const rows = parseSeatLayout("B:15, C:16, D:29, E-H:26, I-J:20, K:18, L-P:29, Q-R:25, S-W:29, X:24, Y-BB:31, CC-EE:32, FF:5");
  assert.equal(rows.length, 31);
  assert.equal(rows.reduce((n, r) => n + r.seats, 0), 811);
  const ranges = checkRowSections(
    [
      { from: "Q", to: "FF", sectionId: GROUND },
      { from: "B", to: "C", sectionId: LOUNGE },
      { from: "D", to: "P", sectionId: LOBBY },
    ],
    rows,
  );
  assert.deepEqual(
    ranges.map((r) => `${r.from}-${r.to}`),
    ["B-C", "D-P", "Q-FF"],
  );
  const real = { rowSections: ranges, serveSectionId: LOBBY };
  const at = (seat: string | null) => servingSection(real, seat, active);
  assert.equal(at("B1"), LOUNGE);
  assert.equal(at("C16"), LOUNGE);
  assert.equal(at("D29"), LOBBY);
  assert.equal(at("P1"), LOBBY);
  assert.equal(at("Q1"), GROUND);
  assert.equal(at("Z31"), GROUND);
  assert.equal(at("AA1"), GROUND);
  assert.equal(at("CC32"), GROUND);
  assert.equal(at("FF5"), GROUND);
  assert.equal(at(null), LOBBY);
  assert.throws(() => checkRowSections([{ from: "FF", to: "Q", sectionId: GROUND }], rows), /backwards/);
  assert.throws(
    () =>
      checkRowSections(
        [
          { from: "Q", to: "BB", sectionId: GROUND },
          { from: "AA", to: "FF", sectionId: LOBBY },
        ],
        rows,
      ),
    /two ranges/,
  );
  assert.deepEqual(cleanRowSections([{ from: "Q", to: "FF", sectionId: GROUND }, { from: "AB", to: "AC", sectionId: GROUND }]), [
    { from: "Q", to: "FF", sectionId: GROUND },
  ]);
});
