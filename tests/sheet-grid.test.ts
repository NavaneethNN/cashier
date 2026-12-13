import { test } from "node:test";
import assert from "node:assert/strict";
import { editKeyMove, keyMove, moveCell, typesCharacter, type GridBounds } from "../src/lib/sheet-grid";

const b: GridBounds = { rows: 10, firstCol: 1, lastCol: 17, page: 4 };

test("sheet grid: arrow moves stay inside the table", () => {
  assert.deepEqual(moveCell({ row: 0, col: 1 }, "up", b), { row: 0, col: 1 });
  assert.deepEqual(moveCell({ row: 0, col: 1 }, "left", b), { row: 0, col: 1 });
  assert.deepEqual(moveCell({ row: 0, col: 1 }, "down", b), { row: 1, col: 1 });
  assert.deepEqual(moveCell({ row: 9, col: 17 }, "down", b), { row: 9, col: 17 });
  assert.deepEqual(moveCell({ row: 9, col: 17 }, "right", b), { row: 9, col: 17 });
  assert.deepEqual(moveCell({ row: 4, col: 14 }, "right", b), { row: 4, col: 15 });
});

test("sheet grid: jumps to the edges and by a page", () => {
  const at = { row: 5, col: 8 };
  assert.deepEqual(moveCell(at, "top", b), { row: 0, col: 8 });
  assert.deepEqual(moveCell(at, "bottom", b), { row: 9, col: 8 });
  assert.deepEqual(moveCell(at, "rowStart", b), { row: 5, col: 1 });
  assert.deepEqual(moveCell(at, "rowEnd", b), { row: 5, col: 17 });
  assert.deepEqual(moveCell(at, "first", b), { row: 0, col: 1 });
  assert.deepEqual(moveCell(at, "last", b), { row: 9, col: 17 });
  assert.deepEqual(moveCell(at, "pageUp", b), { row: 1, col: 8 });
  assert.deepEqual(moveCell(at, "pageDown", b), { row: 9, col: 8 });
  assert.deepEqual(moveCell(at, "pageDown", { ...b, page: 0 }), { row: 6, col: 8 });
});

test("sheet grid: a cell that is no longer in the table is pulled back in", () => {
  assert.deepEqual(moveCell({ row: 12, col: 0 }, "down", b), { row: 9, col: 1 });
  assert.deepEqual(moveCell({ row: 0, col: 3 }, "down", { ...b, rows: 0 }), { row: 0, col: 3 });
});

test("sheet grid: keys move like Excel", () => {
  const none = { jump: false, shift: false };
  assert.equal(keyMove("ArrowDown", none), "down");
  assert.equal(keyMove("ArrowDown", { ...none, jump: true }), "bottom");
  assert.equal(keyMove("ArrowLeft", { ...none, jump: true }), "rowStart");
  assert.equal(keyMove("Enter", none), "down");
  assert.equal(keyMove("Enter", { ...none, shift: true }), "up");
  assert.equal(keyMove("Tab", none), "right");
  assert.equal(keyMove("Tab", { ...none, shift: true }), "left");
  assert.equal(keyMove("Home", none), "rowStart");
  assert.equal(keyMove("Home", { ...none, jump: true }), "first");
  assert.equal(keyMove("End", { ...none, jump: true }), "last");
  assert.equal(keyMove("PageDown", none), "pageDown");
  assert.equal(keyMove("a", none), null);
  assert.equal(keyMove("Escape", none), null);
});

test("sheet grid: while editing, Left and Right save only when typing over the cell", () => {
  assert.equal(editKeyMove("Enter", false, "edit"), "down");
  assert.equal(editKeyMove("Enter", true, "enter"), "up");
  assert.equal(editKeyMove("Tab", false, "edit"), "right");
  assert.equal(editKeyMove("ArrowDown", false, "edit"), "down");
  assert.equal(editKeyMove("ArrowLeft", false, "enter"), "left");
  assert.equal(editKeyMove("ArrowLeft", false, "edit"), null);
  assert.equal(editKeyMove("ArrowRight", false, "edit"), null);
  assert.equal(editKeyMove("5", false, "enter"), null);
  assert.equal(editKeyMove("Escape", false, "enter"), null);
});

test("sheet grid: typing a character starts an edit, shortcuts do not", () => {
  const plain = { ctrl: false, meta: false, alt: false };
  assert.equal(typesCharacter("7", plain), true);
  assert.equal(typesCharacter(".", plain), true);
  assert.equal(typesCharacter("+", plain), true);
  assert.equal(typesCharacter("c", { ...plain, ctrl: true }), false);
  assert.equal(typesCharacter("v", { ...plain, meta: true }), false);
  assert.equal(typesCharacter("Enter", plain), false);
  assert.equal(typesCharacter("F2", plain), false);
});
