import { test } from "node:test";
import assert from "node:assert/strict";
import {
  practiceClosing,
  practiceEdit,
  practiceOpening,
  readPracticeEntry,
  type PracticeEntry,
} from "../src/lib/practice";

const products = [
  { productId: "a", productName: "VEG PUFF", unit: "" },
  { productId: "b", productName: "SAMOSA", unit: "" },
];
const t0 = new Date("2026-12-08T10:00:00Z");
const t1 = new Date("2026-12-08T18:00:00Z");

function ok(r: ReturnType<typeof practiceOpening>): PracticeEntry {
  assert.equal(r.ok, true, r.ok ? "" : r.error);
  return (r as { entry: PracticeEntry }).entry;
}

test("closing alone completes the practice day (opening optional)", () => {
  const e = ok(practiceClosing(null, products, { a: "10+2", b: "0" }, t1));
  assert.equal(e.status, "COMPLETED");
  assert.deepEqual(
    e.items.map((i) => [i.opening, i.closing]),
    [
      [null, 12],
      [null, 0],
    ],
  );
  assert.equal(e.openingAt, null);
  const again = practiceClosing(e, products, { a: "1", b: "1" });
  assert.equal(again.ok, false);
});

test("opening then closing: closing capped by the opening", () => {
  const o = ok(practiceOpening(null, products, { a: "20", b: "5.5" }, t0));
  assert.equal(o.status, "OPENING_COMPLETED");
  const tooMuch = practiceClosing(o, products, { a: "21", b: "1" }, t1);
  assert.equal(tooMuch.ok, false);
  assert.deepEqual(!tooMuch.ok && tooMuch.fieldErrors, {
    a: "Cannot exceed available stock (20)",
  });
  const c = ok(practiceClosing(o, products, { a: "20", b: "5.5" }, t1));
  assert.equal(c.status, "COMPLETED");
  assert.equal(c.openingAt, o.openingAt);
  assert.notEqual(c.version, o.version);
  assert.equal(
    practiceOpening(c, products, { a: "1", b: "1" }).ok,
    false,
    "opening cannot be counted after closing",
  );
});

test("invalid quantities are refused; blanks are allowed (not counted), but not all blank", () => {
  const r = practiceClosing(null, products, { a: "abc" });
  assert.equal(r.ok, false);
  assert.deepEqual(Object.keys((!r.ok && r.fieldErrors) || {}), ["a"]);
  const blankAll = practiceClosing(null, products, { a: "", b: " " });
  assert.equal(blankAll.ok, false);
  assert.match(!blankAll.ok ? blankAll.error : "", /at least one product/);
  const some = ok(practiceClosing(null, products, { a: "", b: "3" }));
  assert.deepEqual(
    some.items.map((i) => i.closing),
    [null, 3],
  );
  assert.equal(practiceOpening(null, [], {}).ok, false);
  assert.equal(
    practiceClosing(null, products, { a: "1", b: "1", zzz: "1" }).ok,
    false,
    "unknown product",
  );
});

test("partial opening: closing capped only where an opening was counted", () => {
  const o = ok(practiceOpening(null, products, { a: "5", b: "" }, t0));
  assert.deepEqual(
    o.items.map((i) => i.opening),
    [5, null],
  );
  const capped = practiceClosing(o, products, { a: "6", b: "100" }, t1);
  assert.deepEqual(!capped.ok && capped.fieldErrors, {
    a: "Cannot exceed available stock (5)",
  });
  const c = ok(practiceClosing(o, products, { a: "", b: "100" }, t1));
  assert.deepEqual(
    c.items.map((i) => [i.opening, i.closing]),
    [
      [5, null],
      [null, 100],
    ],
  );
  const e = ok(practiceEdit(c, { version: c.version, opening: { a: "5", b: "" }, closing: { a: "2", b: "" } }));
  assert.deepEqual(
    e.items.map((i) => i.closing),
    [2, null],
  );
  assert.equal(
    practiceEdit(e, { version: e.version, opening: { a: "5", b: "" }, closing: { a: "", b: "" } }).ok,
    false,
    "cannot blank every closing",
  );
});

test("edit: version, cap, nothing-changed", () => {
  const o = ok(practiceOpening(null, products, { a: "20", b: "5" }, t0));
  const c = ok(practiceClosing(o, products, { a: "3", b: "1" }, t1));
  assert.equal(
    practiceEdit(c, {
      version: "old",
      opening: { a: "20", b: "5" },
      closing: { a: "3", b: "1" },
    }).ok,
    false,
  );
  assert.equal(
    practiceEdit(c, {
      version: c.version,
      opening: { a: "20", b: "5" },
      closing: { a: "3", b: "1" },
    }).ok,
    false,
  );
  const capped = practiceEdit(c, {
    version: c.version,
    opening: { a: "2", b: "5" },
    closing: { a: "3", b: "1" },
  });
  assert.deepEqual(!capped.ok && capped.fieldErrors, {
    "c-a": "Cannot exceed available stock (2)",
  });
  const e = ok(
    practiceEdit(c, {
      version: c.version,
      opening: { a: "25", b: "5" },
      closing: { a: "4", b: "1" },
    }),
  );
  assert.deepEqual(
    e.items.map((i) => [i.opening, i.closing]),
    [
      [25, 4],
      [5, 1],
    ],
  );
});

test("edit of a closing-only day has no opening to edit", () => {
  const c = ok(practiceClosing(null, products, { a: "3", b: "1" }, t1));
  assert.equal(
    practiceEdit(c, {
      version: c.version,
      opening: { a: "9" },
      closing: { a: "3", b: "1" },
    }).ok,
    false,
  );
  const e = ok(
    practiceEdit(c, {
      version: c.version,
      opening: {},
      closing: { a: "100", b: "1" },
    }),
  );
  assert.equal(e.items[0].closing, 100, "no opening, so no upper limit");
});

test("saved practice is read back, malformed data ignored", () => {
  const c = ok(practiceClosing(null, products, { a: "3", b: "1" }, t1));
  assert.deepEqual(readPracticeEntry(JSON.stringify(c)), c);
  assert.equal(readPracticeEntry("{bad"), null);
  assert.equal(
    readPracticeEntry(JSON.stringify({ ...c, status: "CLOSED" })),
    null,
  );
  assert.equal(
    readPracticeEntry(
      JSON.stringify({ ...c, items: [{ ...c.items[0], closing: -1 }] }),
    ),
    null,
  );
  assert.equal(readPracticeEntry(null), null);
});
