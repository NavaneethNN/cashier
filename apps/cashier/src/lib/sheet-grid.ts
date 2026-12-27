/**
 * Spreadsheet-style keyboard movement for the admin Stock Closing table, as in
 * Excel: arrow keys, Enter / Tab (Shift to go back), Home / End, Page Up / Down,
 * and Ctrl (⌘ on a Mac) + arrow, Home or End to jump to an edge.
 */

export type GridCell = { row: number; col: number };
export type GridBounds = { rows: number; firstCol: number; lastCol: number; page: number };
export type GridMove =
  | "up"
  | "down"
  | "left"
  | "right"
  | "rowStart"
  | "rowEnd"
  | "top"
  | "bottom"
  | "first"
  | "last"
  | "pageUp"
  | "pageDown";

/** How the cell being edited was opened: by typing over it (Enter mode) or with F2 / a second click (Edit mode). */
export type EditMode = "enter" | "edit";

const clamp = (n: number, min: number, max: number) => Math.min(Math.max(n, min), Math.max(min, max));

/** The cell reached from `at` by `move`, kept inside the grid. */
export function moveCell(at: GridCell, move: GridMove, b: GridBounds): GridCell {
  const lastRow = Math.max(0, b.rows - 1);
  const row = (r: number) => clamp(r, 0, lastRow);
  const col = (c: number) => clamp(c, b.firstCol, b.lastCol);
  const page = Math.max(1, b.page);
  switch (move) {
    case "up":
      return { row: row(at.row - 1), col: col(at.col) };
    case "down":
      return { row: row(at.row + 1), col: col(at.col) };
    case "left":
      return { row: row(at.row), col: col(at.col - 1) };
    case "right":
      return { row: row(at.row), col: col(at.col + 1) };
    case "rowStart":
      return { row: row(at.row), col: b.firstCol };
    case "rowEnd":
      return { row: row(at.row), col: b.lastCol };
    case "top":
      return { row: 0, col: col(at.col) };
    case "bottom":
      return { row: lastRow, col: col(at.col) };
    case "first":
      return { row: 0, col: b.firstCol };
    case "last":
      return { row: lastRow, col: b.lastCol };
    case "pageUp":
      return { row: row(at.row - page), col: col(at.col) };
    case "pageDown":
      return { row: row(at.row + page), col: col(at.col) };
  }
}

/** The movement for a key pressed while no cell is being edited, or null. `jump`: Ctrl or ⌘ is held. */
export function keyMove(key: string, mods: { jump: boolean; shift: boolean }): GridMove | null {
  switch (key) {
    case "ArrowUp":
      return mods.jump ? "top" : "up";
    case "ArrowDown":
      return mods.jump ? "bottom" : "down";
    case "ArrowLeft":
      return mods.jump ? "rowStart" : "left";
    case "ArrowRight":
      return mods.jump ? "rowEnd" : "right";
    case "Home":
      return mods.jump ? "first" : "rowStart";
    case "End":
      return mods.jump ? "last" : "rowEnd";
    case "PageUp":
      return "pageUp";
    case "PageDown":
      return "pageDown";
    case "Enter":
      return mods.shift ? "up" : "down";
    case "Tab":
      return mods.shift ? "left" : "right";
    default:
      return null;
  }
}

/**
 * The movement that saves the cell being edited and moves on, or null when the key
 * stays in the cell. Enter, Tab, Up and Down always save; Left and Right save only
 * in Enter mode (typing over a cell), and move the caret in Edit mode.
 */
export function editKeyMove(key: string, shift: boolean, mode: EditMode): GridMove | null {
  switch (key) {
    case "Enter":
      return shift ? "up" : "down";
    case "Tab":
      return shift ? "left" : "right";
    case "ArrowUp":
      return "up";
    case "ArrowDown":
      return "down";
    case "ArrowLeft":
      return mode === "enter" ? "left" : null;
    case "ArrowRight":
      return mode === "enter" ? "right" : null;
    default:
      return null;
  }
}

/** Whether a key press types a character, which starts editing the selected cell (replacing its value). */
export function typesCharacter(key: string, mods: { ctrl: boolean; meta: boolean; alt: boolean }): boolean {
  return key.length === 1 && !mods.ctrl && !mods.meta && !mods.alt;
}
