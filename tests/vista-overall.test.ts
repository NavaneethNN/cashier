import { test } from "node:test";
import assert from "node:assert/strict";
import { computeOverall } from "../src/lib/vista-overall";
import { vistaKey } from "../src/lib/vista-products";

const m = (entries: [string, number][]) =>
  new Map(entries.map(([n, q]) => [vistaKey(n), Math.round(q * 1000)]));
const row = (r: ReturnType<typeof computeOverall>["rows"], name: string) =>
  r.find((x) => x.name === name)!;

test("a shortage in Lobby covered by an excess in Gold is OK overall", () => {
  const { rows, summary } = computeOverall({
    gold: [{ name: "VEG PUFF", vistaClosing: 10 }],
    lobbyLounge: [{ name: "VEG PUFF", vistaClosing: 20 }],
    physical: {
      gold: m([["VEG PUFF", 13]]),
      lobby: m([["VEG PUFF", 12]]),
      lounge: m([["VEG PUFF", 5]]),
    },
  });
  const r = row(rows, "VEG PUFF");
  assert.equal(r.vistaTotal, 30);
  assert.equal(r.physicalTotal, 30);
  assert.equal(r.diffGold, 3);
  assert.equal(r.diffLobbyLounge, -3);
  assert.equal(r.difference, 0);
  assert.equal(r.status, "OK");
  assert.equal(r.remarks, "Lobby + Lounge short 3, Gold excess 3: covered");
  assert.deepEqual(summary, {
    shortage: 0,
    excess: 0,
    ok: 1,
    notCounted: 0,
    shortageQty: 0,
    excessQty: 0,
    covered: 1,
  });
});

test("shortage, excess and partly covered", () => {
  const { rows, summary } = computeOverall({
    gold: [
      { name: "SAMOSA", vistaClosing: 10 },
      { name: "MONSTER", vistaClosing: 4 },
    ],
    lobbyLounge: [
      { name: "SAMOSA", vistaClosing: 10 },
      { name: "MONSTER", vistaClosing: 0 },
    ],
    physical: {
      gold: m([
        ["SAMOSA", 12],
        ["MONSTER", 6],
      ]),
      lobby: m([["SAMOSA", 3]]),
      lounge: m([]),
    },
  });
  const s = row(rows, "SAMOSA");
  assert.equal(s.difference, -5);
  assert.equal(s.status, "Shortage");
  assert.equal(
    s.remarks,
    "Lobby + Lounge short 7, Gold excess 2: partly covered",
  );
  assert.equal(s.physicalLounge, null);
  const mo = row(rows, "MONSTER");
  assert.equal(mo.difference, 2);
  assert.equal(mo.status, "Excess");
  assert.equal(mo.diffLobbyLounge, null, "Lobby + Lounge did not count it");
  assert.equal(mo.remarks, "", "Vista 0 there, so nothing to flag");
  assert.equal(summary.shortage, 1);
  assert.equal(summary.shortageQty, 5);
  assert.equal(summary.excess, 1);
  assert.equal(summary.excessQty, 2);
});

test("uncounted locations: flagged when Vista shows stock; nothing counted anywhere", () => {
  const { rows, summary } = computeOverall({
    gold: [
      { name: "ICE CUP", vistaClosing: 5 },
      { name: "PIZZA BOX", vistaClosing: 3 },
      { name: "CHATPLATE", vistaClosing: null },
    ],
    lobbyLounge: [{ name: "ICE CUP", vistaClosing: 10 }],
    physical: { gold: m([]), lobby: m([["ICE CUP", 10]]), lounge: m([]) },
  });
  const ice = row(rows, "ICE CUP");
  assert.equal(
    ice.difference,
    -5,
    "Gold's Vista 5 is not covered by any count",
  );
  assert.equal(ice.status, "Shortage");
  assert.equal(ice.remarks, "Gold not counted (Vista 5)");
  assert.equal(row(rows, "PIZZA BOX").status, "Not counted");
  assert.equal(row(rows, "PIZZA BOX").difference, null);
  assert.equal(row(rows, "CHATPLATE").status, "Not stocked");
  assert.equal(summary.notCounted, 1);
});

test("exact decimals, sheet order, products only on one sheet, duplicates", () => {
  const { rows } = computeOverall({
    gold: [
      { name: "VEG PUFF", vistaClosing: 0.1 },
      { name: "VEG PUFF", vistaClosing: 99 },
      { name: "EGG PUFF", vistaClosing: 1 },
    ],
    lobbyLounge: [
      { name: "veg  puff", vistaClosing: 0.2 },
      { name: "MEDIUM COVER", vistaClosing: 2.005 },
    ],
    physical: {
      gold: m([["VEG PUFF", 0.1]]),
      lobby: m([
        ["VEG PUFF", 0.1],
        ["MEDIUM COVER", 2.005],
      ]),
      lounge: m([["VEG PUFF", 0.1]]),
    },
  });
  assert.deepEqual(
    rows.map((r) => [r.slNo, r.name]),
    [
      [1, "VEG PUFF"],
      [2, "EGG PUFF"],
      [3, "MEDIUM COVER"],
    ],
  );
  const v = rows[0];
  assert.equal(v.vistaTotal, 0.3);
  assert.equal(v.physicalTotal, 0.3);
  assert.equal(v.difference, 0);
  assert.match(v.remarks, /Listed twice in the Gold sheet/);
  assert.equal(rows[2].vistaGold, null);
  assert.equal(rows[2].difference, 0);
  assert.equal(rows[1].status, "Not counted");
});
