import { test } from "node:test";
import assert from "node:assert/strict";
import {
  pairKey,
  pendingEdits,
  planAssignments,
  shownPairs,
  toChanges,
} from "../src/lib/section-assignments";

const lobby = "11111111-1111-4111-8111-111111111111";
const kitchen = "22222222-2222-4222-8222-222222222222";
const cola = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const rice = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

const current = shownPairs([
  { id: cola, sectionIds: [lobby, kitchen] },
  { id: rice, sectionIds: [kitchen] },
]);

test("shownPairs lists every section a product is shown in", () => {
  assert.deepEqual([...current].sort(), [pairKey(kitchen, cola), pairKey(kitchen, rice), pairKey(lobby, cola)].sort());
});

test("pendingEdits drops edits that match the saved state", () => {
  const edits = {
    [pairKey(lobby, cola)]: true, // already shown
    [pairKey(kitchen, cola)]: false, // hide
    [pairKey(lobby, rice)]: true, // show
  };
  assert.deepEqual(pendingEdits(current, edits), {
    [pairKey(kitchen, cola)]: false,
    [pairKey(lobby, rice)]: true,
  });
});

test("toChanges splits keys back into ids", () => {
  assert.deepEqual(toChanges({ [pairKey(lobby, rice)]: true }), [{ sectionId: lobby, productId: rice, shown: true }]);
});

test("planAssignments groups needed changes per section", () => {
  const plan = planAssignments(current, [
    { sectionId: kitchen, productId: cola, shown: false },
    { sectionId: lobby, productId: rice, shown: true },
    { sectionId: kitchen, productId: rice, shown: false },
  ]);
  assert.deepEqual(plan, [
    { sectionId: kitchen, show: [], hide: [cola, rice] },
    { sectionId: lobby, show: [rice], hide: [] },
  ]);
});

test("planAssignments skips changes already applied and repeated pairs", () => {
  const plan = planAssignments(current, [
    { sectionId: lobby, productId: cola, shown: true },
    { sectionId: kitchen, productId: rice, shown: true },
    { sectionId: lobby, productId: rice, shown: true },
    { sectionId: lobby, productId: rice, shown: false },
  ]);
  assert.deepEqual(plan, [{ sectionId: lobby, show: [rice], hide: [] }]);
});

test("planAssignments returns nothing when nothing changes", () => {
  assert.deepEqual(planAssignments(current, []), []);
  assert.deepEqual(planAssignments(current, [{ sectionId: kitchen, productId: cola, shown: true }]), []);
});
