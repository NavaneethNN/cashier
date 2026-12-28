import { test } from "node:test";
import assert from "node:assert/strict";
import { chosenBy, madeInChanges, toggleSection } from "../src/lib/qr/made-in";

test("tapping a section turns it on and off; none left is every section", () => {
  assert.deepEqual(toggleSection([], "lobby"), ["lobby"]);
  assert.deepEqual(toggleSection(["lobby"], "gold"), ["lobby", "gold"]);
  assert.deepEqual(toggleSection(["lobby"], "lobby"), []);
});

test("only items that differ from what is saved are changes, whatever the order", () => {
  const saved = { popcorn: ["gold", "lobby"], pizza: [], coke: ["gold"] };
  assert.deepEqual(madeInChanges(saved, { popcorn: ["lobby", "gold"], pizza: ["kitchen"], coke: ["gold"], gone: ["gold"] }), { pizza: ["kitchen"] });
});

test("a category's button says whether all, some or none of its items have it", () => {
  const items = [["gold"], ["gold", "lobby"], []];
  assert.equal(chosenBy(items, "gold"), "some");
  assert.equal(chosenBy(items, "kitchen"), "none");
  assert.equal(chosenBy(items, null), "some");
  assert.equal(chosenBy([["gold"], ["gold"]], "gold"), "all");
  assert.equal(chosenBy([[], []], null), "all");
  assert.equal(chosenBy([], "gold"), "none");
});
