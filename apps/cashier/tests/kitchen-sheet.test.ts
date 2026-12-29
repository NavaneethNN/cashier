import { test } from "node:test";
import assert from "node:assert/strict";
import { applyAdjustments, combineLocations } from "../src/lib/closing-sheet";
import { combineFigures, kitchenFromLobby, splitReport } from "../src/lib/vista-period";
import { VISTA_PRODUCTS } from "../src/lib/vista-products";
import { fillVistaSheet, stockRows, type StoredFigures, type VistaEntry } from "../src/lib/vista-sheet";

const fig = (name: string, opening: number, received: number, sales: number, wastage: number, extra: Partial<StoredFigures> = {}): StoredFigures => ({
  name,
  inReport: true,
  opening,
  received,
  sales,
  wastage,
  vistaClosing: opening + received - sales - wastage,
  ...extra,
});
const absent = (name: string): StoredFigures => ({ name, inReport: false, opening: null, received: null, sales: null, wastage: null, vistaClosing: null });

test("combine: Receipt, Transfers and Adjustments are kept only when every report gives them", () => {
  const [both] = combineFigures([
    [fig("PIZZA BOX", 5, 3, 1, 0, { receipt: 2, transfers: 1, adjustments: 0 })],
    [fig("PIZZA BOX", 1, 0.5, 0, 0, { receipt: 0.5, transfers: 0, adjustments: 0 })],
  ]);
  assert.equal(both.received, 3.5);
  assert.equal(both.receipt, 2.5);
  assert.equal(both.transfers, 1);
  assert.equal(both.adjustments, 0);
  // An older upload without the split: Received is added, the split is left out.
  const [mixed] = combineFigures([[fig("PIZZA BOX", 5, 3, 1, 0, { receipt: 3, transfers: 0, adjustments: 0 })], [fig("PIZZA BOX", 1, 1, 0, 0)]]);
  assert.equal(mixed.received, 4);
  assert.equal("receipt" in mixed, false);
  // A report without the product does not count against the split.
  const [one] = combineFigures([[fig("PIZZA BOX", 5, 3, 1, 0, { receipt: 3, transfers: 0, adjustments: 0 })], [absent("PIZZA BOX")]]);
  assert.equal(one.receipt, 3);
});

const lobbyReport = [fig("VEG PUFF", 10, 0, 4, 0), fig("PIZZA BOX", 7, 0, 0, 0), fig("CHATPLATE", 2, 0, 0, 0), absent("3 CP PLATE")];
const kitchenOnly = new Set(["pizza box", "chatplate", "3 cp plate"]);

test("kitchen split: the Kitchen's own products in the Lobby report go to the Kitchen sheet", () => {
  const moved = kitchenFromLobby({ lobbyReport, lobbyLocked: null, kitchenLocked: null, kitchenOnly });
  // 3 CP PLATE is not in the Lobby report, VEG PUFF is not a Kitchen product.
  assert.deepEqual([...moved].sort(), ["chatplate", "pizza box"]);
  assert.equal(kitchenFromLobby({ lobbyReport: null, lobbyLocked: null, kitchenLocked: null, kitchenOnly }).size, 0);

  const { lobby, kitchen } = splitReport(lobbyReport, moved);
  assert.deepEqual(
    kitchen.map((f) => f.name),
    ["PIZZA BOX", "CHATPLATE"],
  );
  assert.equal(lobby.length, lobbyReport.length);
  assert.deepEqual(
    lobby.find((f) => f.name === "PIZZA BOX"),
    absent("PIZZA BOX"),
  );
  assert.equal(lobby.find((f) => f.name === "VEG PUFF")!.vistaClosing, 6);
});

test("kitchen split: a locked Lobby sheet keeps what it showed", () => {
  // Locked after the Kitchen had a sheet: it left PIZZA BOX and CHATPLATE out.
  const lockedNew = {
    rows: [
      { name: "VEG PUFF", inReport: true },
      { name: "PIZZA BOX", inReport: false },
      { name: "CHATPLATE", inReport: false },
    ],
  };
  // The ticks changed since (CHATPLATE is no longer the Kitchen's): the locked sheet still decides.
  const moved = kitchenFromLobby({ lobbyReport, lobbyLocked: lockedNew, kitchenLocked: null, kitchenOnly: new Set(["pizza box"]) });
  assert.deepEqual([...moved].sort(), ["chatplate", "pizza box"]);
  // Locked before the Kitchen had a sheet: it shows every product of its report, so the Kitchen takes none.
  const lockedOld = { rows: lobbyReport.map((f) => ({ name: f.name, inReport: f.inReport === true })) };
  assert.equal(kitchenFromLobby({ lobbyReport, lobbyLocked: lockedOld, kitchenLocked: null, kitchenOnly }).size, 0);
});

test("kitchen split: a locked Kitchen sheet keeps what it took", () => {
  const moved = kitchenFromLobby({
    lobbyReport,
    lobbyLocked: null,
    kitchenLocked: { fromLobby: ["PIZZA BOX"] },
    kitchenOnly, // now also CHATPLATE: it stays on the Lobby sheet until the Kitchen is unlocked
  });
  assert.deepEqual([...moved], ["pizza box"]);
});

test("overall: every report and every count is added exactly once", () => {
  const sections = [
    { id: "g", name: "Gold", slug: "gold" },
    { id: "lb", name: "Lobby", slug: "lobby" },
    { id: "ln", name: "Lounge", slug: "lounge" },
    { id: "k", name: "Kitchen", slug: "kitchen" },
  ];
  const productNames = new Map(VISTA_PRODUCTS.map((n) => [`p-${n}`, n]));
  const entry = (sectionId: string, items: [string, number][]): VistaEntry => ({
    sectionId,
    status: "COMPLETED",
    closingStaffName: `${sectionId}-staff`,
    closedAt: null,
    items: items.map(([name, closing]) => ({ productId: `p-${name}`, productName: name, closing })),
  });
  const entries = [
    entry("g", [["VEG PUFF", 3]]),
    entry("lb", [["VEG PUFF", 5]]),
    entry("ln", [["VEG PUFF", 1]]),
    entry("k", [
      ["PIZZA BOX", 9],
      ["CHATPLATE", 2],
    ]),
  ];
  const gold = [fig("VEG PUFF", 4, 0, 1, 0)];
  const kitchenOwn = [fig("PIZZA BOX", 0, 3, 1, 0)];
  const moved = kitchenFromLobby({ lobbyReport, lobbyLocked: null, kitchenLocked: null, kitchenOnly });
  const split = splitReport(lobbyReport, moved);
  const sheetRows = (key: "gold" | "lobby-lounge" | "kitchen", figures: StoredFigures[]) => {
    const sheet = fillVistaSheet({ key, date: "2026-12-13", sections, entries, productNames });
    return applyAdjustments(stockRows(sheet, figures), {}, sheet.ready);
  };
  const goldRows = sheetRows("gold", gold);
  const lobbyRows = sheetRows("lobby-lounge", split.lobby);
  const kitchenRows = sheetRows("kitchen", combineFigures([kitchenOwn, split.kitchen], ["Kitchen", "Lobby"]));
  const row = (rows: typeof goldRows, name: string) => rows.find((r) => r.name === name)!;

  // Kitchen sheet: its own report plus the Lobby report's PIZZA BOX, against the Kitchen count.
  assert.equal(row(kitchenRows, "PIZZA BOX").opening, 7);
  assert.equal(row(kitchenRows, "PIZZA BOX").vistaClosing, 9);
  assert.equal(row(kitchenRows, "PIZZA BOX").variance, 0);
  assert.equal(row(kitchenRows, "CHATPLATE").vistaClosing, 2);
  // Lobby sheet: PIZZA BOX left out, VEG PUFF against Lobby + Lounge.
  assert.equal(row(lobbyRows, "PIZZA BOX").inReport, false);
  assert.equal(row(lobbyRows, "VEG PUFF").physical, 6);

  const overall = combineLocations([goldRows, lobbyRows, kitchenRows], { withVista: true, ready: true });
  const reports = combineFigures([gold, lobbyReport, kitchenOwn]);
  for (const name of ["VEG PUFF", "PIZZA BOX", "CHATPLATE"]) {
    const o = row(overall, name);
    const r = reports.find((f) => f.name === name)!;
    assert.equal(o.opening, r.opening, `${name} opening`);
    assert.equal(o.received, r.received, `${name} received`);
    assert.equal(o.sales, r.sales, `${name} sales`);
    assert.equal(o.vistaClosing, r.vistaClosing, `${name} Vista closing`);
  }
  // Physical: Gold + Lobby + Lounge + Kitchen counts.
  assert.equal(row(overall, "VEG PUFF").physical, 9);
  assert.equal(row(overall, "PIZZA BOX").physical, 9);
  assert.equal(row(overall, "VEG PUFF").vistaClosing, 9);
  assert.equal(row(overall, "VEG PUFF").variance, 0);
});
