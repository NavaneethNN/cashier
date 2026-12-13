import { test } from "node:test";
import assert from "node:assert/strict";
import { nextStaffIds, staffIdClashes } from "../src/lib/staff-ids";

test("staff ids: count up after the highest ID in use, from 1001", () => {
  assert.deepEqual(nextStaffIds([], 3), ["1001", "1002", "1003"]);
  assert.deepEqual(nextStaffIds(["1001", "1004", "admin"], 2), ["1005", "1006"]);
  // Gaps below the highest ID are not reused while there is room above.
  assert.deepEqual(nextStaffIds(["1001", "1010"], 1), ["1011"]);
  // IDs outside 1001–9999 are ignored for counting but never given out again.
  assert.deepEqual(nextStaffIds(["0042", "1000"], 1), ["1001"]);
});

test("staff ids: after 9999 they start again from 1001, skipping taken ones", () => {
  assert.deepEqual(nextStaffIds(["9998", "1001"], 3), ["9999", "1002", "1003"]);
  const all = Array.from({ length: 8999 }, (_, i) => String(1001 + i));
  assert.deepEqual(nextStaffIds(all, 2), []);
  assert.deepEqual(nextStaffIds(all.filter((id) => id !== "5000"), 2), ["5000"]);
});

test("staff ids: taken and repeated IDs in a new list are flagged by row", () => {
  const clashes = staffIdClashes(["1005", "1006", "1005", "1002", "1006"], new Set(["1002"]));
  assert.deepEqual([...clashes], [
    [2, "Used twice in this list"],
    [3, "Already in use"],
    [4, "Used twice in this list"],
  ]);
  assert.equal(staffIdClashes(["1005", "1006"], new Set()).size, 0);
});
