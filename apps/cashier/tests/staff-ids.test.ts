import { test } from "node:test";
import assert from "node:assert/strict";
import { autoStaffIds, nextStaffIds, splitVistaUser, staffIdClashes } from "../src/lib/staff-ids";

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
  assert.deepEqual(
    nextStaffIds(
      all.filter((id) => id !== "5000"),
      2,
    ),
    ["5000"],
  );
});

test("staff ids: taken and repeated IDs in a new list are flagged by row", () => {
  const clashes = staffIdClashes(["1005", "1006", "1005", "1002", "1006"], new Set(["1002"]));
  assert.deepEqual(
    [...clashes],
    [
      [2, "Used twice in this list"],
      [3, "Already in use"],
      [4, "Used twice in this list"],
    ],
  );
  assert.equal(staffIdClashes(["1005", "1006"], new Set()).size, 0);
});

test("staff ids: auto IDs come from 8001–8999, lowest free first, away from Vista's numbers", () => {
  assert.deepEqual(autoStaffIds(["6014", "6200", "1001"], 2), ["8001", "8002"]);
  assert.deepEqual(autoStaffIds(["8001", "8003"], 2), ["8002", "8004"]);
  const block = Array.from({ length: 999 }, (_, i) => String(8001 + i));
  // A full block falls back to the next free ID after the highest in use.
  assert.deepEqual(autoStaffIds([...block, "1001"], 1), ["9000"]);
  assert.deepEqual(autoStaffIds([], 0), []);
});

test("staff ids: Vista user lines split into name and Vista user ID", () => {
  assert.deepEqual(splitVistaUser("JOTHIMANI K (5017)"), { fullName: "JOTHIMANI K", username: "5017" });
  assert.deepEqual(splitVistaUser("  PRATHI G 6067 (6067) "), { fullName: "PRATHI G", username: "6067" });
  assert.deepEqual(splitVistaUser("Suprith . (6162)"), { fullName: "Suprith .", username: "6162" });
  assert.deepEqual(splitVistaUser("Kathir 6033"), { fullName: "Kathir", username: "6033" });
  assert.deepEqual(splitVistaUser("Navaneeth NN"), { fullName: "Navaneeth NN", username: "" });
  assert.deepEqual(splitVistaUser("(6014)"), { fullName: "(6014)", username: "" });
  assert.deepEqual(splitVistaUser("Room 12345"), { fullName: "Room 12345", username: "" });
});
