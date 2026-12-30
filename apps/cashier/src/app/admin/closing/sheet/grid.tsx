"use client";

import {
  Fragment,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { cn } from "cn";
import { usePermit } from "@/components/permit";
import type { ClosingRow } from "@/lib/closing-sheet";
import { saveDraft } from "@/lib/drafts";
import { type GridBounds, type GridMove, keyMove, moveCell, typesCharacter } from "@/lib/sheet-grid";
import { FIRST_COL, headOf } from "./columns";
import { CarryToggle, SheetLayout } from "./contexts";
import { draftBase, draftKey } from "./drafts";
import { Row } from "./row";
import type { ActiveCell, Editing, SheetViewData } from "./types";

/**
 * The table, as a spreadsheet grid: click a cell to select it; arrow keys, Enter, Tab,
 * Home / End and Page Up / Down move; typing, F2 or a second click edits any cell but
 * Total and Variance (the formulas). The header and the product column stay in
 * view while scrolling.
 */
export function Grid({
  data,
  rows,
  editable,
  maxAbs,
  active,
  onActive,
  autoFocus,
  className,
}: {
  data: SheetViewData;
  rows: ClosingRow[];
  editable: boolean;
  maxAbs: number;
  active: ActiveCell | null;
  onActive: (cell: ActiveCell) => void;
  autoFocus: boolean;
  className?: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const layout = useContext(SheetLayout);
  const [editing, setEditing] = useState<Editing | null>(null);
  const canEdit = editable && data.kind === "location";
  const index = new Map(rows.map((r, i) => [r.name, i]));
  const atRow = active ? (index.get(active.name) ?? -1) : -1;
  const atCol = active && atRow >= 0 ? active.col : -1;
  const at = atRow >= 0 ? { row: atRow, col: atCol } : null;

  // Keep the selected cell in view.
  useEffect(() => {
    const el = box.current;
    if (!el || atRow < 0) return;
    const cell = el.querySelector<HTMLElement>(`td[data-r="${atRow}"][data-c="${atCol}"]`);
    if (cell) reveal(el, cell, atCol > FIRST_COL);
  }, [atRow, atCol]);

  useEffect(() => {
    if (autoFocus) box.current?.focus({ preventScroll: true });
  }, [autoFocus]);

  const bounds = (): GridBounds => ({ rows: rows.length, firstCol: FIRST_COL, lastCol: layout.lastCol, page: pageRows(box.current) });
  const select = (row: number, col: number) => {
    const r = rows[row];
    if (r) onActive({ name: r.name, col });
  };

  const fieldAt = (col: number) => (canEdit ? layout.editFields[col] : undefined);

  const startEdit = (row: ClosingRow, col: number, seed: string | null) => {
    const field = fieldAt(col);
    if (!field || data.kind !== "location") return;
    // What was typed is kept on the device straight away, like every keystroke after it.
    if (seed !== null) saveDraft(draftKey(data, row, field), seed, draftBase(row, field));
    onActive({ name: row.name, col });
    setEditing({ name: row.name, col, mode: seed === null ? "edit" : "enter", seed });
  };

  const stopEdit = (move: GridMove | null, refocus: boolean) => {
    setEditing(null);
    if (move && at) {
      const next = moveCell(at, move, bounds());
      select(next.row, next.col);
    }
    if (refocus) box.current?.focus({ preventScroll: true });
  };

  const onKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    // Keys typed into a cell editor are handled there.
    if (e.target !== e.currentTarget || e.nativeEvent.isComposing) return;
    const move = keyMove(e.key, { jump: e.ctrlKey || e.metaKey, shift: e.shiftKey });
    if (!at) {
      if (rows.length > 0 && (move || e.key === "F2")) {
        e.preventDefault();
        select(0, canEdit ? layout.physicalCol : FIRST_COL);
      }
      return;
    }
    const row = rows[at.row];
    if (fieldAt(at.col)) {
      if (e.key === "F2") {
        e.preventDefault();
        startEdit(row, at.col, null);
        return;
      }
      if (e.key === "Backspace" || e.key === "Delete") {
        e.preventDefault();
        startEdit(row, at.col, "");
        return;
      }
      if (typesCharacter(e.key, { ctrl: e.ctrlKey, meta: e.metaKey, alt: e.altKey })) {
        e.preventDefault();
        startEdit(row, at.col, e.key);
        return;
      }
    }
    // Enter (or Space) on an Overall variance opens where it comes from.
    if ((e.key === "Enter" || e.key === " ") && at.col === layout.col.variance && data.kind === "overall") {
      const trigger = box.current?.querySelector<HTMLElement>(`td[data-r="${at.row}"][data-c="${at.col}"] [data-variance-breakdown]`);
      if (trigger) {
        e.preventDefault();
        trigger.click();
        return;
      }
    }
    if (!move) return;
    const next = moveCell(at, move, bounds());
    // At the edge of the table, Tab moves on to the rest of the page as usual.
    if (e.key === "Tab" && next.row === at.row && next.col === at.col) return;
    e.preventDefault();
    select(next.row, next.col);
  };

  const onClick = (e: ReactMouseEvent<HTMLDivElement>) => {
    const el = e.target as HTMLElement;
    if (el.closest("input, button, a, [data-cell-editor]")) return;
    const td = el.closest<HTMLElement>("td[data-c]");
    const r = Number(td?.dataset.r);
    const row = rows[r];
    if (!td || !row) return;
    const c = Math.max(FIRST_COL, Number(td.dataset.c));
    // A second click (or a double click) on the selected cell edits it, where it can be changed.
    if (fieldAt(c) && at?.row === r && at.col === c) startEdit(row, c, null);
    else select(r, c);
  };

  return (
    <div
      ref={box}
      tabIndex={0}
      aria-label="Closing sheet table. Arrow keys move between cells; type a number or a sum to change a value. Total and Variance are formulas."
      onKeyDown={onKeyDown}
      onClick={onClick}
      onMouseDown={(e) => {
        // A double click selects the cell, not the word under the pointer.
        if (e.detail > 1 && !(e.target as HTMLElement).closest("input")) e.preventDefault();
      }}
      className={cn(
        // relative: hidden labels (sr-only, absolutely placed) stay inside the scrolling table instead of widening the page.
        "relative overflow-auto overscroll-contain outline-none focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:ring-inset",
        className,
      )}
      data-testid="closing-grid"
    >
      <table className="w-full min-w-max border-separate border-spacing-0 text-sm tabular-nums">
        <thead className="sticky top-0 z-20 text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
          <tr>
            <Th className="sticky left-0 z-30 hidden w-10 text-center sm:table-cell">Sl.</Th>
            <Th className="sticky left-0 z-30 min-w-32 text-left sm:left-10 sm:min-w-44" active={atCol === FIRST_COL} stickyEnd>
              Item description
            </Th>
            {layout.columns.map((c) => {
              const head = headOf(c, data);
              return (
                <Th
                  key={c.key}
                  sub={head.sub}
                  title={head.title}
                  active={atCol === layout.col[c.key]}
                  className={cn(c.staff && "bg-sky-100/95 text-sky-900", c.formula && "italic", c.className)}
                >
                  {c.key === "prevShortage" ? <CarryHead data={data} /> : c.label}
                </Th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {groupRows(rows).map(({ group, rows: inGroup }) => (
            <Fragment key={group}>
              <tr>
                <td colSpan={layout.columns.length + 2} className="border-b bg-muted px-3 py-1 text-xs font-semibold text-muted-foreground">
                  {/* The row spans the whole table, so its label sticks on its own to stay in view. */}
                  <span className="sticky left-3 inline-block">{group}</span>
                </td>
              </tr>
              {inGroup.map((row) => {
                const r = index.get(row.name)!;
                return (
                  <Row
                    key={row.name}
                    row={row}
                    r={r}
                    data={data}
                    canEdit={canEdit}
                    maxAbs={maxAbs}
                    activeCol={r === atRow ? atCol : null}
                    editing={editing?.name === row.name ? editing : null}
                    onEdit={startEdit}
                    onStop={stopEdit}
                  />
                );
              })}
            </Fragment>
          ))}
          {rows.length === 0 && (
            <tr>
              <td colSpan={layout.columns.length + 2} className="px-3 py-10 text-center text-sm text-muted-foreground">
                No products match.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

/** Scrolls the table just enough to show a cell, clear of the sticky header and (optionally) the product column. */
function reveal(box: HTMLElement, cell: HTMLElement, clearStickyColumn: boolean) {
  const b = box.getBoundingClientRect();
  const c = cell.getBoundingClientRect();
  const top = b.top + (box.querySelector("thead")?.getBoundingClientRect().height ?? 0);
  const bottom = b.top + box.clientHeight;
  if (c.top < top) box.scrollTop -= top - c.top;
  else if (c.bottom > bottom) box.scrollTop += c.bottom - bottom;
  const left = clearStickyColumn ? (box.querySelector("th[data-sticky-end]")?.getBoundingClientRect().right ?? b.left) : b.left;
  const right = b.left + box.clientWidth;
  if (c.left < left) box.scrollLeft -= left - c.left;
  else if (c.right > right) box.scrollLeft += c.right - right;
}

/** About how many rows fit in the table's view, for Page Up / Page Down. */
function pageRows(box: HTMLElement | null): number {
  const cell = box?.querySelector("td[data-r]");
  if (!box || !cell) return 10;
  const head = box.querySelector("thead")?.getBoundingClientRect().height ?? 0;
  return Math.max(1, Math.floor((box.clientHeight - head) / Math.max(1, cell.getBoundingClientRect().height)) - 1);
}

function groupRows(rows: ClosingRow[]) {
  const out: { group: string; rows: ClosingRow[] }[] = [];
  for (const row of rows) {
    const last = out.at(-1);
    if (last?.group === row.group) last.rows.push(row);
    else out.push({ group: row.group, rows: [row] });
  }
  return out;
}

/**
 * The Prev. shift difference header: the sheet's checkbox. On the Overall sheet it ticks
 * every open location sheet's box at once; it shows ticked when every sheet's box is,
 * and half ticked when only some are.
 */
function CarryHead({ data }: { data: SheetViewData }) {
  const toggle = useContext(CarryToggle);
  const { canEdit } = usePermit();
  if (data.kind !== "location") {
    const all = data.carry.length === data.locations.length;
    const checked = toggle.shown ?? all;
    const mixed = toggle.shown === null && data.carry.length > 0 && !all;
    const label = "Take the previous shift's difference off each variance on every open sheet";
    return (
      <label className="inline-flex cursor-pointer items-center gap-1.5" title={label}>
        <input
          type="checkbox"
          checked={checked}
          ref={(el) => {
            if (el) el.indeterminate = mixed;
          }}
          disabled={!canEdit || data.locked || toggle.pending}
          onChange={(e) => toggle.set(mixed ? true : e.target.checked)}
          aria-label={label}
          className="size-4 cursor-pointer accent-primary disabled:cursor-not-allowed"
          data-testid="closing-overall-carry"
        />
        Prev. shift
      </label>
    );
  }
  return (
    <label className="inline-flex cursor-pointer items-center gap-1.5" title="Take the previous shift's difference off each variance">
      <input
        type="checkbox"
        checked={data.carry}
        disabled={!canEdit || data.lock !== null || toggle.pending}
        onChange={(e) => toggle.set(e.target.checked)}
        aria-label="Take the previous shift's difference off each variance"
        className="size-4 cursor-pointer accent-primary disabled:cursor-not-allowed"
        data-testid="closing-carry"
      />
      Prev. shift
    </label>
  );
}

function Th({
  children,
  className,
  sub,
  active,
  stickyEnd,
  title,
}: {
  children: ReactNode;
  className?: string;
  sub?: string;
  title?: string;
  active?: boolean;
  stickyEnd?: boolean;
}) {
  return (
    <th
      data-sticky-end={stickyEnd || undefined}
      title={title}
      className={cn(
        "border-r border-b bg-muted/95 px-2 py-1.5 text-right align-bottom whitespace-nowrap backdrop-blur sm:px-3",
        className,
        active && "bg-emerald-100/95 text-emerald-900",
      )}
    >
      <span className="block leading-tight">{children}</span>
      {sub && <span className="block text-[10px] leading-tight font-normal normal-case opacity-80">{sub}</span>}
    </th>
  );
}
