"use client";

import {
  Fragment,
  useEffect,
  useMemo,
  useRef,
  useState,
  useTransition,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from "react";
import Link from "next/link";
import { createPortal } from "react-dom";
import { toast } from "sonner";
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  BarChart3,
  Check,
  CheckCircle2,
  CircleAlert,
  CircleDashed,
  Clock,
  Download,
  Loader2,
  Lock,
  LockOpen,
  Maximize2,
  Minimize2,
  RotateCcw,
  Search,
} from "lucide-react";
import { cn } from "cn";
import { adjustClosing, lockClosingSheet, unlockClosingSheet } from "@/actions/closing";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { Button, buttonVariants } from "@/components/ui/button";
import { useAction } from "@/hooks/use-action";
import { type AdjustField, changedByAdmin, type ClosingRow, rowField, summarize, type Tone, toneOf } from "@/lib/closing-sheet";
import type { DayStatus } from "@/lib/constants";
import { formatDateLong } from "@/lib/dates";
import { clearDraft, loadDraft, saveDraft, useHasDraft } from "@/lib/drafts";
import { formatQuantity, parseOptionalQuantity } from "@/lib/quantity";
import { type EditMode, editKeyMove, type GridBounds, type GridMove, keyMove, moveCell, typesCharacter } from "@/lib/sheet-grid";
import type { ReceiptDiff, VistaPeriod } from "@/lib/vista-period";
import type { UploadSheet } from "@/lib/vista-sheet";
import { vistaKey } from "@/lib/vista-products";
import { VarianceChart } from "../stock-charts";
import { VistaUpload } from "../vista-upload";

type Base = { date: string; period: VistaPeriod; periodTitle: string; rows: ClosingRow[]; downloadHref: string };

export type SheetViewData =
  | (Base & {
      kind: "location";
      sheet: UploadSheet;
      title: string;
      ready: boolean;
      waitingFor: string[];
      notClosed: string[];
      staffNames: string[];
      sections: { name: string; slug: string; status: DayStatus; entryId: string | null }[];
      /** The sheet's own Vista report (the Kitchen's is optional). */
      upload: { fileName: string; at: string; by: string | null } | null;
      /** The Vista columns are filled (Kitchen: from its own report and/or the Lobby report). */
      vistaIn: boolean;
      /** The report still needed before locking ("Gold", "Lobby"), or null. */
      missingReport: string | null;
      /** Where the figures come from, when the Lobby report is shared with the Kitchen. */
      vistaNote: string | null;
      lock: { at: string; by: string | null } | null;
      receiptDiffs: ReceiptDiff[];
      receiptsEntered: number;
    })
  | (Base & {
      kind: "overall";
      locked: boolean;
      withVista: boolean;
      ready: boolean;
      locations: { key: string; title: string; vistaIn: boolean; vista: string; ready: boolean; locked: boolean; href: string }[];
    });

type LocationData = Extract<SheetViewData, { kind: "location" }>;

type Filter = "all" | Tone | "adjusted";

const FILTERS: { key: Filter; label: string }[] = [
  { key: "all", label: "All products" },
  { key: "short", label: "Shortage" },
  { key: "even", label: "Balanced" },
  { key: "excess", label: "Excess" },
  { key: "none", label: "Not compared" },
  { key: "adjusted", label: "Changed by you" },
];

/** The selected cell: its product and its column (0 = Sl., 1 = Item description, then COLUMNS). */
type ActiveCell = { name: string; col: number };
/** The cell being edited (its product and column), how it was opened, and the character typed to open it. */
type Editing = { name: string; col: number; mode: EditMode; seed: string | null };

const q = (n: number | null) => formatQuantity(n);
const signed = (n: number) => (n > 0 ? `+${q(n)}` : q(n));

/** Row and cell colours: red for a shortage, white when it balances, green for an excess. */
const ROW_TONE: Record<Tone, string> = {
  short: "bg-red-50",
  excess: "bg-emerald-50",
  even: "bg-white",
  none: "bg-white",
};
const CELL_TONE: Record<Tone, string> = {
  short: "bg-red-100 text-red-900",
  excess: "bg-emerald-100 text-emerald-900",
  even: "bg-white text-foreground",
  none: "bg-white text-foreground",
};
const BAR_TONE: Record<Tone, string> = {
  short: "bg-red-500",
  excess: "bg-emerald-500",
  even: "bg-slate-200",
  none: "bg-transparent",
};

/**
 * The table's columns after Sl. No and Item description: the columns of the
 * downloaded Stock Closing Sheet, in its order, with the staff's Receipt and Rejection
 * beside the figures they are checked against. Vista's Receipt shows the sheet's
 * Received (the report's Receipt + Transfers + Adjustments, so older uploads that did
 * not keep that split show it too), followed by Transfers and Adjustments.
 */
const COLUMNS: { key: string; label: string; sub?: string; staff?: boolean; className?: string }[] = [
  { key: "opening", label: "Opening", sub: "stock" },
  { key: "receipt", label: "Receipt", sub: "Vista" },
  { key: "transfers", label: "Transfers", sub: "Vista" },
  { key: "adjustments", label: "Adjustments", sub: "Vista" },
  { key: "staffReceipt", label: "Receipt", sub: "staff", staff: true },
  { key: "complimentary", label: "Compli-", sub: "mentary" },
  { key: "wastage", label: "Wastage" },
  { key: "staffRejection", label: "Rejection", sub: "staff", staff: true },
  { key: "total", label: "Total" },
  { key: "sales", label: "Sales" },
  { key: "vistaClosing", label: "Vista", sub: "closing" },
  { key: "physical", label: "Physical", sub: "closing", className: "min-w-24" },
  { key: "variance", label: "Variance", className: "min-w-28" },
  { key: "returnToStore", label: "Return", sub: "to store" },
  { key: "remarks", label: "Remarks", className: "min-w-44 text-left" },
];

/** Column index of each key in COLUMNS (after Sl. and Item description). */
const COL: Record<string, number> = Object.fromEntries(COLUMNS.map((c, i) => [c.key, i + 2]));
/** Cells the keyboard moves between: Item description to Remarks (Sl. is skipped; phones hide it). */
const FIRST_COL = 1;
const LAST_COL = COLUMNS.length + 1;
const PHYSICAL_COL = COL.physical;
/** The columns the admin can change, by column index: the staff Receipt and Rejection, and Physical closing. */
const EDIT_FIELDS: Partial<Record<number, AdjustField>> = {
  [COL.staffReceipt]: "receipt",
  [COL.staffRejection]: "rejection",
  [PHYSICAL_COL]: "physical",
};

/** Typed text that means the value already shown (12.50 for 12.5, 10+2 for 12) changes nothing. */
function sameQuantity(typed: string, shown: string): boolean {
  if (typed.trim() === shown) return true;
  const a = parseOptionalQuantity(typed);
  const b = parseOptionalQuantity(shown);
  return a.ok && b.ok && a.value === b.value;
}

const FIELD_LABEL: Record<AdjustField, string> = {
  physical: "Physical closing",
  receipt: "Receipt (staff)",
  rejection: "Rejection (staff)",
};
/** The reset button under a changed value: back to what the staff counted or entered. */
const STAFF_LABEL: Record<AdjustField, string> = { physical: "Staff count", receipt: "Staff entry", rejection: "Staff entry" };
/** The selected cell's frame, Excel's green. */
const ACTIVE_CELL = "outline-2 -outline-offset-2 outline-emerald-600";

const sheetTitle = (data: SheetViewData) => `${data.kind === "location" ? data.title : "Overall"} · ${data.periodTitle}`;

/**
 * The Stock Closing table of one sheet: every product with its Vista figures, the
 * physical closing (editable until locked) and the variance, coloured red / white /
 * green. Above it: staff counts, the Vista upload, the summary and the actions. The
 * table works like a spreadsheet and can fill the window (Full screen; Esc leaves it).
 */
export function ClosingSheetView({ data }: { data: SheetViewData }) {
  const [filter, setFilter] = useState<Filter>("all");
  const [search, setSearch] = useState("");
  const [fullScreen, setFullScreen] = useState(false);
  const [active, setActive] = useState<ActiveCell | null>(null);
  const summary = useMemo(() => summarize(data.rows), [data.rows]);
  const editable = data.kind === "location" && !data.lock;
  const locked = data.kind === "location" ? data.lock !== null : data.locked;

  const visible = data.rows.filter((r) => {
    if (search && !r.name.toLowerCase().includes(search.trim().toLowerCase())) return false;
    if (filter === "all") return true;
    if (filter === "adjusted") return changedByAdmin(r);
    return toneOf(r) === filter;
  });
  const variance = data.rows.filter((r) => r.variance !== null).map((r) => ({ name: r.name, variance: r.variance! }));
  const maxAbs = Math.max(0, ...variance.map((v) => Math.abs(v.variance)));

  const table = (
    <SheetTable
      data={data}
      rows={visible}
      search={search}
      onSearch={setSearch}
      filter={filter}
      onFilter={setFilter}
      fullScreen={fullScreen}
      onFullScreen={setFullScreen}
      active={active}
      onActive={setActive}
      editable={editable}
      locked={locked}
      maxAbs={maxAbs}
    />
  );

  return (
    <section className="space-y-4" data-testid="closing-sheet">
      {data.kind === "location" ? <LocationHeader data={data} /> : <OverallHeader data={data} />}

      <SummaryTiles summary={summary} filter={filter} onFilter={setFilter} />

      {fullScreen ? (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-dashed bg-card p-3 text-sm text-muted-foreground">
            The sheet is open in full screen.
            <Button variant="outline" onClick={() => setFullScreen(false)}>
              <Minimize2 /> Exit full screen
            </Button>
          </div>
          <FullScreen label={`${sheetTitle(data)} closing sheet`} onOpenChange={setFullScreen}>
            {table}
          </FullScreen>
        </>
      ) : (
        table
      )}

      {variance.length > 0 && (
        <details className="rounded-2xl border bg-card p-3 sm:p-4">
          <summary className="cursor-pointer text-sm font-medium">
            <BarChart3 className="mr-1.5 inline size-4 text-primary" />
            Variance chart
          </summary>
          <div className="mt-3">
            <VarianceChart items={variance} />
          </div>
        </details>
      )}
    </section>
  );
}

/**
 * Shows the sheet over the whole window. Esc leaves full screen, except when it is
 * cancelling a cell edit, clearing the search or closing a dialog (those come first).
 */
function FullScreen({ label, onOpenChange, children }: { label: string; onOpenChange: (open: boolean) => void; children: ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.isComposing) return;
      const target = e.target instanceof HTMLElement ? e.target : null;
      if (target?.closest("[data-cell-editor]")) return;
      if (target instanceof HTMLInputElement && target.type === "search" && target.value) return;
      if (document.querySelector('[role="dialog"]:not([data-sheet-full-screen]), [role="alertdialog"]')) return;
      e.preventDefault();
      onOpenChange(false);
    };
    // Capture: runs before the dialog or editor that the key may be meant for has closed.
    window.addEventListener("keydown", onKey, true);
    const html = document.documentElement;
    const overflow = html.style.overflow;
    html.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey, true);
      html.style.overflow = overflow;
    };
  }, [onOpenChange]);

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={label}
      data-sheet-full-screen
      data-testid="closing-full-screen-view"
      className="fixed inset-0 z-50 flex flex-col bg-card pb-[env(safe-area-inset-bottom)]"
    >
      {children}
    </div>,
    document.body,
  );
}

type SheetTableProps = {
  data: SheetViewData;
  rows: ClosingRow[];
  search: string;
  onSearch: (search: string) => void;
  filter: Filter;
  onFilter: (filter: Filter) => void;
  fullScreen: boolean;
  onFullScreen: (open: boolean) => void;
  active: ActiveCell | null;
  onActive: (cell: ActiveCell) => void;
  editable: boolean;
  locked: boolean;
  maxAbs: number;
};

/** The sheet's toolbar, table and footer: in the page, or filling the window in full screen. */
function SheetTable({
  data,
  rows,
  search,
  onSearch,
  filter,
  onFilter,
  fullScreen,
  onFullScreen,
  active,
  onActive,
  editable,
  locked,
  maxAbs,
}: SheetTableProps) {
  return (
    <div className={fullScreen ? "flex min-h-0 flex-1 flex-col" : "overflow-hidden rounded-2xl border bg-card"}>
      {fullScreen && (
        <div className="flex items-center gap-3 border-b px-3 py-2 sm:px-4">
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold sm:text-base">{sheetTitle(data)}</p>
            <p className="truncate text-xs text-muted-foreground">
              {formatDateLong(data.date)}
              {locked && " · locked"}
            </p>
          </div>
          <Button variant="outline" size="lg" onClick={() => onFullScreen(false)} aria-keyshortcuts="Escape" data-testid="closing-exit-full-screen">
            <Minimize2 />
            <span className="hidden sm:inline">Exit full screen</span>
            <span className="sm:hidden">Exit</span>
            <kbd className="hidden rounded border bg-muted px-1 font-sans text-[10px] leading-4 text-muted-foreground sm:inline">Esc</kbd>
          </Button>
        </div>
      )}

      {/* Toolbar */}
      <div className="flex flex-wrap items-center gap-2 border-b p-2 sm:p-3">
        <label className="relative flex min-w-0 flex-1 items-center sm:max-w-56">
          <Search className="pointer-events-none absolute left-2.5 size-4 text-muted-foreground" aria-hidden />
          <input
            type="search"
            value={search}
            onChange={(e) => onSearch(e.target.value)}
            onKeyDown={(e) => {
              // Esc clears the search first; pressed again in full screen, it leaves full screen.
              if (e.key === "Escape" && search) {
                e.preventDefault();
                onSearch("");
              }
            }}
            placeholder="Find product"
            aria-label="Find product"
            className="h-8 w-full rounded-lg border border-input bg-background pr-2 pl-8 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
          />
        </label>
        {fullScreen && (
          <select
            value={filter}
            onChange={(e) => onFilter(e.target.value as Filter)}
            aria-label="Show products"
            className="h-8 rounded-lg border border-input bg-background px-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            {FILTERS.map((f) => (
              <option key={f.key} value={f.key}>
                {f.label}
              </option>
            ))}
          </select>
        )}
        <Legend className="hidden lg:flex" />
        <div className="ml-auto flex flex-wrap gap-2">
          {!fullScreen && (
            <Button variant="outline" onClick={() => onFullScreen(true)} data-testid="closing-full-screen">
              <Maximize2 /> Full screen
            </Button>
          )}
          <a href={data.downloadHref} className={buttonVariants({ variant: "outline" })} data-testid="closing-download">
            <Download /> Download sheet
          </a>
          {data.kind === "location" && <LockButton data={data} />}
        </div>
      </div>

      {editable && (
        <p className={cn("border-b bg-primary/5 px-3 py-1.5 text-xs text-muted-foreground", fullScreen && "hidden sm:block")}>
          Select a <span className="font-medium text-foreground">Receipt</span>,{" "}
          <span className="font-medium text-foreground">Rejection</span> (staff) or{" "}
          <span className="font-medium text-foreground">Physical closing</span> cell and type a number, or tap it twice, to change it. Enter
          saves and moves down, Esc cancels, arrow keys move. The staff&apos;s own counts and entries stay as they were; your changes show a
          blue dot.
        </p>
      )}

      <Grid
        data={data}
        rows={rows}
        editable={editable}
        maxAbs={maxAbs}
        active={active}
        onActive={onActive}
        autoFocus={fullScreen}
        className={fullScreen ? "min-h-0 flex-1" : "max-h-[70dvh]"}
      />

      <div className="flex flex-wrap items-center justify-between gap-2 border-t px-3 py-2 text-xs text-muted-foreground">
        <Legend />
        <span>
          {rows.length} of {data.rows.length} products
          {locked && (
            <>
              {" "}
              · <Lock className="inline size-3" /> locked
            </>
          )}
        </span>
      </div>
    </div>
  );
}

/**
 * The table, as a spreadsheet grid: click a cell to select it; arrow keys, Enter, Tab,
 * Home / End and Page Up / Down move; typing, F2 or a second click edits a Receipt or
 * Rejection (staff) or Physical closing cell. The header and the product column stay in
 * view while scrolling.
 */
function Grid({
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

  const bounds = (): GridBounds => ({ rows: rows.length, firstCol: FIRST_COL, lastCol: LAST_COL, page: pageRows(box.current) });
  const select = (row: number, col: number) => {
    const r = rows[row];
    if (r) onActive({ name: r.name, col });
  };

  const fieldAt = (col: number) => (canEdit ? EDIT_FIELDS[col] : undefined);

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
        select(0, canEdit ? PHYSICAL_COL : FIRST_COL);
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
      aria-label="Closing sheet table. Arrow keys move between cells; type a number to change a staff Receipt, staff Rejection or Physical closing value."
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
            {COLUMNS.map((c) => (
              <Th key={c.key} sub={c.sub} active={atCol === COL[c.key]} className={cn(c.staff && "bg-sky-100/95 text-sky-900", c.className)}>
                {c.label}
              </Th>
            ))}
          </tr>
        </thead>
        <tbody>
          {groupRows(rows).map(({ group, rows: inGroup }) => (
            <Fragment key={group}>
              <tr>
                <td colSpan={COLUMNS.length + 2} className="border-b bg-muted px-3 py-1 text-xs font-semibold text-muted-foreground">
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
              <td colSpan={COLUMNS.length + 2} className="px-3 py-10 text-center text-sm text-muted-foreground">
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

function Th({
  children,
  className,
  sub,
  active,
  stickyEnd,
}: {
  children: ReactNode;
  className?: string;
  sub?: string;
  active?: boolean;
  stickyEnd?: boolean;
}) {
  return (
    <th
      data-sticky-end={stickyEnd || undefined}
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

const milli = (n: number | null) => Math.round((n ?? 0) * 1000);
/** The sheet's Total (H = Opening + Received): blank when the row has no Vista figures. */
const totalOf = (r: ClosingRow) =>
  [r.opening, r.received, r.wastage, r.sales].every((v) => v === null) ? null : (milli(r.opening) + milli(r.received)) / 1000;

function Row({
  row,
  r,
  data,
  canEdit,
  maxAbs,
  activeCol,
  editing,
  onEdit,
  onStop,
}: {
  row: ClosingRow;
  r: number;
  data: SheetViewData;
  canEdit: boolean;
  maxAbs: number;
  activeCol: number | null;
  editing: Editing | null;
  onEdit: (row: ClosingRow, col: number, seed: string | null) => void;
  onStop: (move: GridMove | null, refocus: boolean) => void;
}) {
  const tone = toneOf(row);
  const base = "cursor-cell border-r border-b px-2 py-1.5 text-right sm:px-3";
  const td = (c: number, className: string | undefined, children?: ReactNode) => (
    <td data-r={r} data-c={c} className={cn(base, className, activeCol === c && ACTIVE_CELL)}>
      {children}
    </td>
  );
  const vista = (n: number | null) => (row.inReport ? q(n) : "");
  const staffCell = "bg-sky-500/[0.06] text-sky-950";
  // The staff's Receipt and Rejection are checked against Vista's Received and Wastage (blank counts as 0).
  const hasUpload = data.kind === "overall" ? data.withVista : data.vistaIn;
  const receiptOff = hasUpload && (row.inReport || row.staffReceipt !== null) && milli(row.staffReceipt) !== milli(row.received);
  const rejectionOff = hasUpload && (row.inReport || row.staffRejection !== null) && milli(row.staffRejection) !== milli(row.wastage);
  const off = "font-semibold text-amber-700 underline decoration-amber-400 decoration-dotted underline-offset-2";
  /** A cell the admin can change: edited in place on an open location sheet, else shown as it is. */
  const field = (c: number, f: AdjustField, className: string | undefined, valueClassName?: string, title?: string) =>
    td(
      c,
      cn(className, canEdit && data.kind === "location" && "p-0 sm:p-0"),
      canEdit && data.kind === "location" ? (
        <EditableCell
          row={row}
          data={data}
          field={f}
          editing={editing?.col === c ? editing : null}
          onFocusEdit={() => onEdit(row, c, null)}
          onStop={onStop}
          valueClassName={valueClassName}
          title={title}
        />
      ) : (
        <FieldValue row={row} field={f} valueClassName={valueClassName} title={title} />
      ),
    );
  return (
    <tr className={ROW_TONE[tone]} data-tone={tone} data-testid={`closing-row-${vistaKey(row.name)}`}>
      <td
        data-r={r}
        data-c={0}
        className={cn(
          base,
          ROW_TONE[tone],
          "sticky left-0 z-10 hidden text-center text-xs text-muted-foreground sm:table-cell",
          activeCol !== null && "bg-emerald-100 font-semibold text-emerald-900",
        )}
      >
        {row.slNo}
      </td>
      {td(
        FIRST_COL,
        cn(ROW_TONE[tone], "sticky left-0 z-10 max-w-32 text-left sm:left-10 sm:max-w-60"),
        <span className="flex items-center gap-1.5">
          <span className={cn("h-5 w-1 shrink-0 rounded-full", BAR_TONE[tone])} aria-hidden />
          <span className="block truncate text-xs font-medium sm:text-sm" title={row.name}>
            {row.name}
          </span>
        </span>,
      )}
      {td(COL.opening, undefined, vista(row.opening))}
      {td(COL.receipt, "font-medium", vista(row.received))}
      {td(COL.transfers, undefined, vista(row.transfers))}
      {td(COL.adjustments, undefined, vista(row.adjustments))}
      {field(COL.staffReceipt, "receipt", staffCell, cn(receiptOff && off), receiptOff ? `Vista receipt ${q(row.received ?? 0)}` : undefined)}
      {td(COL.complimentary, undefined)}
      {td(COL.wastage, undefined, vista(row.wastage))}
      {field(COL.staffRejection, "rejection", staffCell, cn(rejectionOff && off), rejectionOff ? `Vista wastage ${q(row.wastage ?? 0)}` : undefined)}
      {td(COL.total, undefined, q(totalOf(row)))}
      {td(COL.sales, undefined, vista(row.sales))}
      {td(COL.vistaClosing, "font-medium", row.inReport ? q(row.vistaClosing) : <span className="text-muted-foreground">—</span>)}
      {field(PHYSICAL_COL, "physical", CELL_TONE[tone], "font-semibold")}
      {td(COL.variance, CELL_TONE[tone], <VarianceCell row={row} tone={tone} maxAbs={maxAbs} />)}
      {td(COL.returnToStore, undefined)}
      {td(
        COL.remarks,
        "max-w-72 text-left text-xs whitespace-normal",
        <>
          {row.notCounted && <span className="block font-medium text-warning">Not counted</span>}
          {row.remark && <span className="block text-muted-foreground">{row.remark}</span>}
          {row.flags.map((f) => (
            <span key={f} className="flex items-start gap-1 text-warning">
              <CircleAlert className="mt-0.5 size-3 shrink-0" /> {f}
            </span>
          ))}
          {(receiptOff || rejectionOff) && (
            <span className="block text-amber-700">
              {[receiptOff && "Receipt", rejectionOff && "Rejection"].filter(Boolean).join(" and ")} differ from Vista
            </span>
          )}
        </>,
      )}
    </tr>
  );
}

/** A figure the admin can change: once changed, a blue dot and the staff's own figure under it. */
function FieldValue({
  row,
  field,
  className,
  valueClassName,
  title,
}: {
  row: ClosingRow;
  field: AdjustField;
  className?: string;
  valueClassName?: string;
  title?: string;
}) {
  const f = rowField(row, field);
  return (
    <span className={cn("block", className)}>
      <span className={cn("inline-flex items-center gap-1", valueClassName)} title={title}>
        {f.adjusted && <span className="size-1.5 shrink-0 rounded-full bg-primary" title="Changed by you" />}
        {f.value === null ? <span className="font-normal text-muted-foreground">—</span> : q(f.value)}
      </span>
      {f.adjusted && <span className="block text-[10px] leading-tight font-normal text-muted-foreground">staff {q(f.staff)}</span>}
    </span>
  );
}

function VarianceCell({ row, tone, maxAbs }: { row: ClosingRow; tone: Tone; maxAbs: number }) {
  if (row.variance === null) return <span className="text-muted-foreground">—</span>;
  const pct = maxAbs === 0 ? 0 : Math.max(8, (Math.abs(row.variance) / maxAbs) * 100);
  const label = tone === "short" ? `Short ${q(-row.variance)}` : tone === "excess" ? `Excess ${q(row.variance)}` : "Balanced";
  return (
    <span className="flex items-center justify-end gap-2" title={label}>
      <span className="hidden h-1.5 w-12 overflow-hidden rounded-full bg-black/5 sm:block" aria-hidden>
        {tone !== "even" && (
          <span className={cn("block h-full rounded-full", BAR_TONE[tone], tone === "short" && "ml-auto")} style={{ width: `${pct}%` }} />
        )}
      </span>
      <span
        className={cn(
          "inline-flex min-w-14 items-center justify-center gap-0.5 rounded-md px-1.5 py-0.5 text-xs font-semibold",
          tone === "short" && "bg-red-600 text-white",
          tone === "excess" && "bg-emerald-600 text-white",
          tone === "even" && "border bg-white text-foreground",
        )}
      >
        {tone === "short" ? <ArrowDown className="size-3" /> : tone === "excess" ? <ArrowUp className="size-3" /> : <Check className="size-3" />}
        {tone === "even" ? "0" : signed(row.variance)}
        <span className="sr-only">{label}</span>
      </span>
    </span>
  );
}

/** Where a typed value is kept on the device (Physical closing keeps its original key). */
const draftKey = (data: LocationData, row: ClosingRow, field: AdjustField) =>
  `closing:${data.date}:${data.period}:${data.sheet}:${vistaKey(row.name)}${field === "physical" ? "" : `:${field}`}`;
const fieldText = (row: ClosingRow, field: AdjustField) => {
  const { value } = rowField(row, field);
  return value === null ? "" : String(value);
};
/** The figure a draft was typed over (the staff's or the admin's value); a draft for another figure is dropped. */
const draftBase = (row: ClosingRow, field: AdjustField) => `${rowField(row, field).adjusted ? "a" : "s"}:${fieldText(row, field)}`;

/**
 * A Receipt or Rejection (staff) or Physical closing cell, edited in place like a
 * spreadsheet cell. Typed values stay on the device until saved, and the table moves on
 * while one saves.
 */
function EditableCell({
  row,
  data,
  field,
  editing,
  onFocusEdit,
  onStop,
  valueClassName,
  title,
}: {
  row: ClosingRow;
  data: LocationData;
  field: AdjustField;
  editing: Editing | null;
  onFocusEdit: () => void;
  onStop: (move: GridMove | null, refocus: boolean) => void;
  valueClassName?: string;
  title?: string;
}) {
  const key = draftKey(data, row, field);
  const current = fieldText(row, field);
  const base = draftBase(row, field);
  const shown = rowField(row, field);
  const hasDraft = useHasDraft(key, base);
  const [text, setText] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  /** This edit was saved or cancelled, so the blur that follows must not save it again. */
  const done = useRef(false);
  const open = editing !== null || hasDraft || pending;
  const value = text ?? editing?.seed ?? loadDraft<string>(key, base) ?? current;

  useEffect(() => {
    if (!editing) return;
    done.current = false;
    const el = input.current;
    if (!el) return;
    el.focus({ preventScroll: true });
    // Typing over the cell puts the caret after what was typed; F2 or a second click selects the value.
    if (editing.mode === "enter") el.setSelectionRange(el.value.length, el.value.length);
    else el.select();
  }, [editing]);

  const cancel = () => {
    done.current = true;
    clearDraft(key);
    setText(null);
    setError(null);
    onStop(null, true);
  };

  const commit = (next: string | null, move: GridMove | null, refocus: boolean) => {
    if (done.current) return;
    done.current = true;
    onStop(move, refocus);
    if (next !== null && sameQuantity(next, current)) {
      clearDraft(key);
      setText(null);
      setError(null);
      return;
    }
    start(async () => {
      try {
        const res = await adjustClosing({ date: data.date, period: data.period, sheet: data.sheet, product: row.name, field, value: next });
        setText(null);
        if (res.ok) {
          clearDraft(key);
          setError(null);
        } else {
          // The typed value stays (as a draft) with the message, for another try.
          setError(res.error);
          toast.error(`${row.name}, ${FIELD_LABEL[field]}: ${res.error}`);
        }
      } catch {
        setText(null);
        toast.error("Could not reach the server. Check your connection and try again.");
      }
    });
  };

  if (!open) {
    return (
      <span className="block px-2 py-1.5 sm:px-3">
        <FieldValue row={row} field={field} className="border-b border-dashed border-current/25" valueClassName={valueClassName} title={title} />
      </span>
    );
  }

  return (
    <div data-cell-editor className="space-y-1 px-1.5 py-1">
      <div className="relative">
        <input
          ref={input}
          inputMode="decimal"
          enterKeyHint="next"
          autoComplete="off"
          // The input fills the cell; size 1 stops its default width (20 characters) from widening the column.
          size={1}
          value={value}
          disabled={pending}
          aria-label={`${FIELD_LABEL[field]} of ${row.name}`}
          aria-invalid={error ? true : undefined}
          onChange={(e) => {
            setText(e.target.value);
            setError(null);
            saveDraft(key, e.target.value, base);
          }}
          onFocus={() => {
            if (!editing) onFocusEdit();
          }}
          onBlur={() => {
            if (editing) commit(value, null, false);
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === "Escape") {
              e.preventDefault();
              cancel();
              return;
            }
            const move = editKeyMove(e.key, e.shiftKey, editing?.mode ?? "edit");
            if (move) {
              e.preventDefault();
              commit(value, move, true);
            }
          }}
          className="h-8 w-full min-w-20 rounded-md border border-primary bg-white px-2 text-right text-sm font-semibold text-foreground ring-3 ring-primary/20 outline-none aria-invalid:border-destructive"
        />
        {pending && <Loader2 className="absolute top-2 left-1.5 size-4 animate-spin text-primary" />}
      </div>
      {error && <p className="text-left text-[11px] leading-tight text-destructive">{error}</p>}
      {shown.adjusted && editing && (
        <button
          type="button"
          className="flex w-full items-center justify-end gap-1 text-[11px] font-medium text-primary"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => commit(null, null, true)}
          disabled={pending}
        >
          <RotateCcw className="size-3" /> {STAFF_LABEL[field]} {q(shown.staff)}
        </button>
      )}
    </div>
  );
}

function Legend({ className }: { className?: string }) {
  return (
    <span className={cn("flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground", className)}>
      <span className="flex items-center gap-1">
        <span className="size-3 rounded-sm border border-red-300 bg-red-100" /> Shortage
      </span>
      <span className="flex items-center gap-1">
        <span className="size-3 rounded-sm border bg-white" /> Balanced
      </span>
      <span className="flex items-center gap-1">
        <span className="size-3 rounded-sm border border-emerald-300 bg-emerald-100" /> Excess
      </span>
    </span>
  );
}

function SummaryTiles({
  summary,
  filter,
  onFilter,
}: {
  summary: ReturnType<typeof summarize>;
  filter: Filter;
  onFilter: (f: Filter) => void;
}) {
  const tile = (f: Filter, label: string, value: number, sub: string | null, cls: string, active: string) => (
    <button
      type="button"
      onClick={() => onFilter(filter === f ? "all" : f)}
      aria-pressed={filter === f}
      className={cn(
        "rounded-xl border px-3 py-2 text-left transition-shadow outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
        cls,
        filter === f && active,
      )}
    >
      <span className="block text-[11px] font-medium">{label}</span>
      <span className="flex items-baseline gap-1.5">
        <span className="text-xl font-semibold tabular-nums">{value}</span>
        {sub && <span className="text-xs tabular-nums opacity-80">{sub}</span>}
      </span>
    </button>
  );
  return (
    <div className="space-y-2">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" data-testid="closing-summary">
        {tile("short", "Shortage", summary.short, summary.short ? `−${q(summary.shortQty)}` : null, "border-red-200 bg-red-50 text-red-900", "ring-2 ring-red-400")}
        {tile("even", "Balanced", summary.even, null, "bg-white text-foreground", "ring-2 ring-slate-400")}
        {tile(
          "excess",
          "Excess",
          summary.excess,
          summary.excess ? `+${q(summary.excessQty)}` : null,
          "border-emerald-200 bg-emerald-50 text-emerald-900",
          "ring-2 ring-emerald-400",
        )}
        {tile("none", "Not compared", summary.open, null, "bg-muted/50 text-muted-foreground", "ring-2 ring-slate-400")}
      </div>
      {(summary.adjusted > 0 || filter !== "all") && (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          {summary.adjusted > 0 && (
            <button
              type="button"
              onClick={() => onFilter(filter === "adjusted" ? "all" : "adjusted")}
              aria-pressed={filter === "adjusted"}
              className={cn(
                "inline-flex h-6 items-center gap-1 rounded-full border px-2 font-medium",
                filter === "adjusted" ? "border-primary bg-primary text-primary-foreground" : "border-primary/30 bg-primary/5 text-primary",
              )}
            >
              <span className={cn("size-1.5 rounded-full", filter === "adjusted" ? "bg-primary-foreground" : "bg-primary")} />
              {summary.adjusted} changed by you
            </button>
          )}
          {filter !== "all" && (
            <button type="button" className="font-medium text-primary hover:underline" onClick={() => onFilter("all")}>
              Show all products
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/** A section's count status; opens the count (to view, correct, close or reopen it) once there is one. */
function SectionChip({ name, status, entryId }: { name: string; status: DayStatus; entryId: string | null }) {
  const done = status === "COMPLETED" || status === "CLOSED";
  const Icon = status === "CLOSED" ? Lock : done ? CheckCircle2 : status === "OPENING_COMPLETED" ? Clock : CircleDashed;
  const className = cn(
    "inline-flex h-7 items-center gap-1 rounded-full border px-2.5 text-xs font-medium",
    done ? "border-success/30 bg-success/10 text-success" : "border-border bg-muted text-muted-foreground",
    entryId && (done ? "hover:bg-success/20" : "hover:bg-muted/70 hover:text-foreground"),
  );
  const content = (
    <>
      <Icon className="size-3.5" aria-hidden />
      {name}
      <span className="font-normal opacity-80">{status === "CLOSED" ? "closed" : done ? "submitted" : "counting"}</span>
      {entryId && <ArrowRight className="size-3 opacity-70" aria-hidden />}
    </>
  );
  return entryId ? (
    <Link href={`/admin/closing/counts/${entryId}`} className={className} title={`Open the ${name} count`}>
      {content}
    </Link>
  ) : (
    <span className={className}>{content}</span>
  );
}

function LocationHeader({ data }: { data: Extract<SheetViewData, { kind: "location" }> }) {
  return (
    <div className="space-y-3 rounded-2xl border bg-card p-3 sm:p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-base font-semibold">
            {data.title} · {data.periodTitle}
          </h3>
          <p className="text-xs text-muted-foreground">
            Vista report against the {data.period === "morning" ? "morning" : "evening"} closing count
          </p>
        </div>
        {data.lock ? (
          <span className="inline-flex items-center gap-1.5 rounded-full border border-success/30 bg-success/10 px-2.5 py-1 text-xs font-medium text-success">
            <Lock className="size-3.5" /> Locked{data.lock.by ? ` by ${data.lock.by}` : ""} · {data.lock.at}
          </span>
        ) : (
          <span className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium text-muted-foreground">
            <LockOpen className="size-3.5" /> Open for changes
          </span>
        )}
      </div>

      <div className="grid gap-3 md:grid-cols-2">
        <div className="space-y-1.5 rounded-xl bg-muted/50 p-3">
          <p className="text-xs font-medium text-muted-foreground">Staff closing count → Physical closing</p>
          <div className="flex flex-wrap gap-1.5">
            {data.sections.map((s) => (
              <SectionChip key={s.slug} name={s.name} status={s.status} entryId={s.entryId} />
            ))}
          </div>
          <p className="text-xs text-muted-foreground">
            {data.staffNames.length > 0 ? (
              <>
                Counted by <span className="text-foreground">{data.staffNames.join(", ")}</span>
              </>
            ) : (
              "No closing count submitted yet."
            )}
            {!data.lock && data.notClosed.length > 0 && <> · staff can still edit until you lock</>}
          </p>
        </div>
        <div className="space-y-1.5 rounded-xl bg-muted/50 p-3">
          <p className="text-xs font-medium text-muted-foreground">Vista Cost of Sales report</p>
          {data.lock ? (
            <p className="flex items-center gap-1.5 text-sm">
              <CheckCircle2 className="size-4 text-success" /> {data.upload?.fileName ?? (data.vistaIn ? "From the Lobby report" : "Uploaded")}
            </p>
          ) : (
            <VistaUpload date={data.date} period={data.period} sheet={data.sheet} label={data.title} uploaded={Boolean(data.upload)} />
          )}
          {data.upload && (
            <p className="truncate text-xs text-muted-foreground" title={data.upload.fileName}>
              {data.upload.fileName} · {data.upload.at}
              {data.upload.by && ` · ${data.upload.by}`}
            </p>
          )}
          {data.vistaNote && (
            <p className="text-xs text-muted-foreground" data-testid="closing-vista-note">
              {data.vistaNote}
            </p>
          )}
        </div>
      </div>

      <Checks data={data} />
    </div>
  );
}

/** Staff Receipt & Rejection against Vista, and the report's own warnings. */
function Checks({ data }: { data: Extract<SheetViewData, { kind: "location" }> }) {
  if (!data.vistaIn) return null;
  const flagged = data.rows.filter((r) => r.flags.length > 0);
  const diffs = data.receiptDiffs;
  if (flagged.length === 0 && diffs.length === 0)
    return (
      <p className="flex items-center gap-1.5 text-xs text-success">
        <CheckCircle2 className="size-3.5" />
        {data.receiptsEntered === 0
          ? "No Vista warnings. Staff entered no Receipt & Rejection."
          : "No Vista warnings, and staff Receipt & Rejection match Vista."}
      </p>
    );
  return (
    <details className="rounded-xl border p-2.5 text-xs" data-testid="closing-checks">
      <summary className="cursor-pointer font-medium text-warning">
        <CircleAlert className="mr-1 inline size-3.5" />
        {[
          flagged.length && `${flagged.length} Vista warning${flagged.length === 1 ? "" : "s"}`,
          diffs.length && `Receipt & Rejection differ for ${diffs.length} product${diffs.length === 1 ? "" : "s"}`,
        ]
          .filter(Boolean)
          .join(" · ")}
      </summary>
      {flagged.length > 0 && (
        <ul className="mt-2 space-y-0.5">
          {flagged.map((r) => (
            <li key={r.name}>
              <span className="font-medium">{r.name}:</span> {r.flags.join("; ")}
            </li>
          ))}
        </ul>
      )}
      {diffs.length > 0 && (
        <table className="mt-2 w-full">
          <thead className="text-muted-foreground">
            <tr>
              <th className="py-0.5 text-left font-medium">Product</th>
              <th className="py-0.5 text-right font-medium">Receipt staff / Vista</th>
              <th className="py-0.5 text-right font-medium">Rejection staff / Vista</th>
            </tr>
          </thead>
          <tbody>
            {diffs.map((d) => (
              <tr key={d.name}>
                <td className="py-0.5">{d.name}</td>
                <td className={cn("py-0.5 text-right tabular-nums", d.staffReceipt !== d.vistaReceived && "text-destructive")}>
                  {q(d.staffReceipt)} / {q(d.vistaReceived)}
                </td>
                <td className={cn("py-0.5 text-right tabular-nums", d.staffRejection !== d.vistaWastage && "text-destructive")}>
                  {q(d.staffRejection)} / {q(d.vistaWastage)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </details>
  );
}

function OverallHeader({ data }: { data: Extract<SheetViewData, { kind: "overall" }> }) {
  return (
    <div className="space-y-3 rounded-2xl border bg-card p-3 sm:p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-base font-semibold">Overall · {data.periodTitle}</h3>
          <p className="text-xs text-muted-foreground">
            Gold, Lobby + Lounge and Kitchen added together. Change values in their own tabs.
          </p>
        </div>
        {data.locked && (
          <span className="inline-flex items-center gap-1.5 rounded-full border border-success/30 bg-success/10 px-2.5 py-1 text-xs font-medium text-success">
            <Lock className="size-3.5" /> All locked
          </span>
        )}
      </div>
      <div className="grid gap-2 sm:grid-cols-3">
        {data.locations.map((l) => (
          <a key={l.key} href={l.href} className="flex items-center justify-between gap-2 rounded-xl bg-muted/50 p-3 text-sm hover:bg-muted">
            <span className="font-medium">{l.title}</span>
            <span className="flex flex-wrap justify-end gap-1.5 text-xs">
              <Pill ok={l.ready}>{l.ready ? "Counts in" : "Counting"}</Pill>
              <Pill ok={l.vistaIn}>{l.vista}</Pill>
              {l.locked && (
                <Pill ok>
                  <Lock className="size-3" /> Locked
                </Pill>
              )}
            </span>
          </a>
        ))}
      </div>
      {!data.withVista && (
        <p className="text-xs text-muted-foreground">
          Vista columns fill in once the Gold and Lobby Vista reports are uploaded (the Kitchen report is optional).
        </p>
      )}
    </div>
  );
}

function Pill({ ok, children }: { ok: boolean; children: ReactNode }) {
  return (
    <span
      className={cn(
        "inline-flex h-6 items-center gap-1 rounded-full border px-2 font-medium",
        ok ? "border-success/30 bg-success/10 text-success" : "border-border bg-background text-muted-foreground",
      )}
    >
      {children}
    </span>
  );
}

function LockButton({ data }: { data: Extract<SheetViewData, { kind: "location" }> }) {
  const [open, setOpen] = useState(false);
  const target = { date: data.date, period: data.period, sheet: data.sheet };
  const lock = useAction(() => lockClosingSheet(target));
  const unlock = useAction(() => unlockClosingSheet(target));
  const summary = summarize(data.rows);

  if (data.lock) {
    return (
      <>
        <Button variant="outline" onClick={() => setOpen(true)}>
          <LockOpen /> Unlock
        </Button>
        <ConfirmDialog
          open={open}
          onOpenChange={setOpen}
          title={`Unlock ${data.title} ${data.periodTitle.toLowerCase()} closing?`}
          description="You can change values and replace the Vista report again. The staff counts stay closed; to let staff edit one, open it from its section above (or Staff counts) and reopen it."
          confirmLabel="Unlock"
          pending={unlock.pending}
          onConfirm={async () => {
            if (await unlock.run()) setOpen(false);
          }}
        />
      </>
    );
  }

  const blocked = data.missingReport
    ? `Upload the ${data.missingReport} Vista report first`
    : !data.ready
      ? `Waiting for ${data.waitingFor.join(" and ")}`
      : null;
  return (
    <>
      <Button onClick={() => setOpen(true)} disabled={blocked !== null} title={blocked ?? undefined} data-testid="closing-lock">
        <Lock /> Lock closing
      </Button>
      {blocked && <span className="self-center text-xs text-muted-foreground">{blocked}</span>}
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title={`Lock ${data.title} ${data.periodTitle.toLowerCase()} closing?`}
        description={
          <>
            {summary.short} shortage{summary.short === 1 ? "" : "s"}, {summary.excess} excess, {summary.even} balanced
            {summary.adjusted > 0 && `, ${summary.adjusted} product${summary.adjusted === 1 ? "" : "s"} changed by you`}. The sheet is kept exactly as
            shown, {data.sheet === "kitchen" ? "the Vista reports it uses" : "the Vista report"} can no longer be replaced, and the staff counts of {data.sections.map((s) => s.name).join(" and ")} are closed so
            staff can no longer edit them. You can unlock it later.
          </>
        }
        confirmLabel="Lock closing"
        pending={lock.pending}
        onConfirm={async () => {
          if (await lock.run()) setOpen(false);
        }}
      />
    </>
  );
}
