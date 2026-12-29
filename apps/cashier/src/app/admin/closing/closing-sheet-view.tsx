"use client";

import {
  Fragment,
  useEffect,
  createContext,
  useContext,
  useMemo,
  useOptimistic,
  useRef,
  useState,
  useTransition,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from "react";
import Link from "next/link";
import { createPortal } from "react-dom";
import { Popover } from "@base-ui/react/popover";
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
  Info,
  Loader2,
  Lock,
  LockOpen,
  Maximize2,
  Minimize2,
  RotateCcw,
  Search,
} from "lucide-react";
import { cn } from "cn";
import { adjustClosing, lockClosingSheet, setClosingCarry, setOverallCarry, unlockClosingSheet } from "@/actions/closing";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { AreaLink, usePermit } from "@/components/permit";
import { Button, buttonVariants } from "@kg/ui/button";
import { useAction } from "@/hooks/use-action";
import { useLiveHold } from "@kg/ui/hooks/use-live-hold";
import {
  type AdjustField,
  type Adjustments,
  adjustmentKey,
  NOTE_MAX,
  changedByAdmin,
  type ClosingRow,
  computeRow,
  readFigure,
  rowField,
  summarize,
  type Tone,
  toneOf,
  type VariancePart,
  varianceSummary,
  physicalToneOf,
  withShortage,
} from "@/lib/closing-sheet";
import type { DayStatus } from "@/lib/constants";
import { formatDateLong } from "@kg/core/dates";
import { clearDraft, loadDraft, saveDraft, useHasDraft } from "@/lib/drafts";
import { formatQuantity } from "@kg/core/quantity";
import { type EditMode, editKeyMove, type GridBounds, type GridMove, keyMove, moveCell, typesCharacter } from "@/lib/sheet-grid";
import type { ReceiptDiff, VistaPeriod } from "@/lib/vista-period";
import type { UploadSheet } from "@/lib/vista-sheet";
import { vistaKey } from "@/lib/vista-products";
import { type PreviousSheet, previousSheetsText } from "@/lib/operation-mode";
import { addFlash, FLASH_MS, type Flash, flashKey, liveChanges, type LiveField } from "@/lib/closing-live";
import { VarianceChart } from "../stock-charts";
import { VistaUpload } from "../vista-upload";

type Base = {
  date: string;
  period: VistaPeriod;
  periodTitle: string;
  /** The previous shift(s) whose differences show in Prev. shift difference (one per kind of product in Operation 2). */
  previous: PreviousSheet[];
  rows: ClosingRow[];
  downloadHref: string;
  /** The physical opening screen for the date. */
  openingHref: string;
};

export type SheetViewData =
  | (Base & {
      kind: "location";
      sheet: UploadSheet;
      title: string;
      /** The admin's saved changes, from which the rows are worked out again on every edit. */
      adjustments: Adjustments;
      /** The sheet's checkbox: the previous shift's difference is taken off each variance. */
      carry: boolean;
      /** The previous shift's same sheet is locked (else its differences may still change). */
      previousLocked: boolean;
      /** The previous shifts whose same sheet is still open (empty when all are locked). */
      previousOpen: PreviousSheet[];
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
      /** The physical opening: sections and shifts still missing it, and how many were entered or carried forward (null when locked). */
      opening: { missing: string[]; entered: number; carried: number } | null;
    })
  | (Base & {
      kind: "overall";
      locked: boolean;
      /** The sheets whose checkbox is on (their differences are taken off the overall variance). */
      carry: string[];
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
 * downloaded Stock Closing Sheet, in its order, with Vista's Transfers and Adjustments
 * (which make up Received with the report's Receipt) and the staff's Receipt and
 * Rejection beside the figures they are checked against. Every column can be changed
 * (`field`) but Total and Variance, the sheet's formulas, which follow the figures they
 * are made of, and Prev. shift difference, which comes from the previous shift's sheet
 * (its header holds the sheet's checkbox that takes it off the variance).
 */
const COLUMNS: { key: string; label: string; sub?: string; staff?: boolean; className?: string; field?: AdjustField; formula?: string }[] = [
  { key: "opening", label: "Opening", sub: "stock", field: "opening" },
  { key: "transfers", label: "Transfers", sub: "Vista", field: "transfers" },
  { key: "adjustments", label: "Adjustments", sub: "Vista", field: "adjustments" },
  { key: "staffReceipt", label: "Receipt", sub: "staff", staff: true, field: "receipt" },
  { key: "complimentary", label: "Compli-", sub: "mentary", field: "complimentary" },
  { key: "wastage", label: "Wastage", field: "wastage" },
  { key: "staffRejection", label: "Rejection", sub: "staff", staff: true, field: "rejection" },
  { key: "total", label: "Total", sub: "= Opening + Received", formula: "Opening + Received (Transfers + Adjustments)" },
  { key: "sales", label: "Sales", field: "sales" },
  { key: "vistaClosing", label: "Vista", sub: "closing", field: "vistaClosing" },
  { key: "physical", label: "Physical", sub: "closing", className: "min-w-24", field: "physical" },
  { key: "prevShortage", label: "Prev. shift", sub: "difference", className: "min-w-28" },
  { key: "variance", label: "Vista variance", sub: "= Physical − Vista", className: "min-w-28", formula: "Physical closing − Vista closing" },
  { key: "physicalOpening", label: "Physical", sub: "opening", className: "min-w-24" },
  {
    key: "physicalVariance",
    label: "Physical variance",
    sub: "= Phys. − (Opening + Rec. − Sales − Wast.)",
    className: "min-w-32",
    formula: "Physical closing − (Physical opening + Received − Sales − Wastage)",
  },
  { key: "returnToStore", label: "Return", sub: "to store", field: "returnToStore" },
  { key: "remarks", label: "Remarks", className: "min-w-44 text-left", field: "note" },
];

/** Column index of each key in COLUMNS (after Sl. and Item description). */
const COL: Record<string, number> = Object.fromEntries(COLUMNS.map((c, i) => [c.key, i + 2]));
/** Cells the keyboard moves between: Item description to Remarks (Sl. is skipped; phones hide it). */
const FIRST_COL = 1;
const LAST_COL = COLUMNS.length + 1;
const PHYSICAL_COL = COL.physical;
/** The columns the admin can change, by column index. */
const EDIT_FIELDS: Partial<Record<number, AdjustField>> = Object.fromEntries(COLUMNS.flatMap((c, i) => (c.field ? [[i + 2, c.field]] : [])));

/** Typed text that means the value already shown (12.50 for 12.5, 10+2 for 12) changes nothing. */
function sameFigure(field: AdjustField, typed: string, shown: string): boolean {
  if (typed.trim() === shown) return true;
  const a = readFigure(field, typed);
  const b = readFigure(field, shown);
  return a.ok && b.ok && a.value === b.value;
}

const FIELD_LABEL: Record<AdjustField, string> = {
  opening: "Opening stock",
  transfers: "Transfers (Vista)",
  adjustments: "Adjustments (Vista)",
  receipt: "Receipt (staff)",
  complimentary: "Complimentary",
  wastage: "Wastage",
  rejection: "Rejection (staff)",
  sales: "Sales",
  vistaClosing: "Vista closing",
  physical: "Physical closing",
  returnToStore: "Return to store",
  note: "Note",
};
/** Where a column's figure comes from before the admin changes it, for the reset button and the line under a changed figure. */
const ORIGIN: Record<AdjustField, "staff" | "Vista" | null> = {
  opening: "Vista",
  transfers: "Vista",
  adjustments: "Vista",
  receipt: "staff",
  complimentary: null,
  wastage: "Vista",
  rejection: "staff",
  sales: "Vista",
  vistaClosing: "Vista",
  physical: "staff",
  returnToStore: null,
  note: null,
};
/** The reset button under a changed value: back to what the staff counted or entered, or to Vista's figure. */
const RESET_LABEL: Record<AdjustField, string> = {
  opening: "Vista",
  transfers: "Vista",
  adjustments: "Vista",
  receipt: "Staff entry",
  complimentary: "Clear",
  wastage: "Vista",
  rejection: "Staff entry",
  sales: "Vista",
  vistaClosing: "Vista",
  physical: "Staff count",
  returnToStore: "Clear",
  note: "Clear note",
};
/** The selected cell's frame, Excel's green. */
const ACTIVE_CELL = "outline-2 -outline-offset-2 outline-emerald-600";
/** The figures that change from outside the sheet, and the column each is highlighted in when it does. */
const LIVE_FIELDS: LiveField[] = ["physical", "receipt", "rejection", "opening"];
const FIELD_FLASH: Partial<Record<AdjustField, LiveField>> = { physical: "physical", receipt: "receipt", rejection: "rejection" };

const sheetTitle = (data: SheetViewData) => `${data.kind === "location" ? data.title : "Overall"} · ${data.periodTitle}`;

/**
 * The Stock Closing table of one sheet: every product with its Vista figures, the
 * physical closing (editable until locked) and the variance, coloured red / white /
 * green. Above it: staff counts, the Vista upload, the summary and the actions. The
 * table works like a spreadsheet and can fill the window (Full screen; Esc leaves it).
 */
export function ClosingSheetView({ data: served }: { data: SheetViewData }) {
  // Each edit is applied here at once, and every figure that follows from it (Received,
  // Total, Vista closing, Variance, the colours, the tiles and the chart) is worked out
  // again with the same formulas the server uses, while the change saves.
  const [adjustments, applyEdit] = useOptimistic(served.kind === "location" ? served.adjustments : NO_ADJUSTMENTS, (current: Adjustments, edit: Edit) => {
    const next = { ...current };
    if (edit.reset) delete next[edit.key];
    else next[edit.key] = edit.value;
    return next;
  });
  // The checkbox moves the variances at once too, while it saves.
  const [carry, setCarry] = useOptimistic(served.kind === "location" ? served.carry : false);
  // The Overall checkbox ticks every open location sheet's box; it shows the new state while it saves.
  const [overallCarry, setOverallCarryShown] = useOptimistic<boolean | null>(null);
  const carryAction = useAction((on: boolean) => {
    if (served.kind === "overall") {
      setOverallCarryShown(on);
      return setOverallCarry({ date: served.date, period: served.period, carry: on });
    }
    setCarry(on);
    return setClosingCarry({ date: served.date, period: served.period, sheet: served.sheet, carry: on });
  });
  const data = useMemo<SheetViewData>(
    () =>
      served.kind === "location" && !served.lock && (adjustments !== served.adjustments || carry !== served.carry)
        ? {
            ...served,
            carry,
            rows: served.rows.map((r) => withShortage(r.source ? computeRow(r.source, adjustments) : r, r.prevShortage, carry)),
          }
        : served,
    [served, adjustments, carry],
  );
  const [filter, setFilter] = useState<Filter>("all");
  const [search, setSearch] = useState("");
  const [fullScreen, setFullScreen] = useState(false);
  const [active, setActive] = useState<ActiveCell | null>(null);
  // When the page updates by itself (ClosingLive), the figures that came from outside the sheet (a staff
  // count or entry, the physical opening) are highlighted for a moment, so the change is seen.
  const [seen, setSeen] = useState(served);
  const [flash, setFlash] = useState<Flash | null>(null);
  if (seen !== served) {
    setSeen(served);
    const changes = liveChanges(seen.rows, served.rows);
    if (changes.size > 0) setFlash((f) => addFlash(f, changes));
  }
  useEffect(() => {
    if (!flash) return;
    const timer = setTimeout(() => setFlash(null), FLASH_MS + 500);
    return () => clearTimeout(timer);
  }, [flash]);
  const summary = useMemo(() => summarize(data.rows), [data.rows]);
  const { canEdit } = usePermit();
  const editable = canEdit && data.kind === "location" && !data.lock;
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
    <ApplyEdit.Provider value={applyEdit}>
      <CarryToggle.Provider value={{ pending: carryAction.pending, shown: overallCarry, set: (on) => void carryAction.run(on) }}>
        <LiveFlash.Provider value={flash}>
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
        </LiveFlash.Provider>
      </CarryToggle.Provider>
    </ApplyEdit.Provider>
  );
}

type Edit = { key: string; value: number | string | null; reset: boolean };
const NO_ADJUSTMENTS: Adjustments = {};
/** Applies an edit to the table at once (inside the transition that saves it). */
const ApplyEdit = createContext<(edit: Edit) => void>(() => {});
/** The cells highlighted because their figure just changed from outside the sheet. */
const LiveFlash = createContext<Flash | null>(null);

/**
 * The highlight over a changed cell: it fades out on its own (a new key restarts it). Behind the
 * cell's text (the cell is its stacking context) and never in the way of a click or a tap.
 */
function FlashMark() {
  return (
    <span
      aria-hidden
      data-testid="closing-live-flash"
      className="pointer-events-none absolute inset-0 -z-10 animate-[live-flash_3s_ease-out_forwards] motion-reduce:animate-none motion-reduce:bg-amber-200/60"
    />
  );
}
/** Ticks or unticks the sheet's Prev. shift difference checkbox. */
const CarryToggle = createContext<{ pending: boolean; shown: boolean | null; set: (on: boolean) => void }>({
  pending: false,
  shown: null,
  set: () => {},
});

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
function SheetTable({ data, rows, search, onSearch, filter, onFilter, fullScreen, onFullScreen, active, onActive, editable, locked, maxAbs }: SheetTableProps) {
  const { canLock } = usePermit();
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
          {/* Keyed by the lock: when someone else locks or unlocks the sheet, an open "Lock?" never turns into "Unlock?". */}
          {data.kind === "location" && canLock && <LockButton key={data.lock ? "locked" : "open"} data={data} />}
        </div>
      </div>

      <PreviousNote data={data} />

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
 * Home / End and Page Up / Down move; typing, F2 or a second click edits any cell but
 * Total and Variance (the formulas). The header and the product column stay in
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
    // Enter (or Space) on an Overall variance opens where it comes from.
    if ((e.key === "Enter" || e.key === " ") && at.col === COL.variance && data.kind === "overall") {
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
            {COLUMNS.map((c) => {
              const head = headOf(c, data);
              return (
                <Th
                  key={c.key}
                  sub={head.sub}
                  title={head.title}
                  active={atCol === COL[c.key]}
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

/** Some difference of the previous shift is taken off this sheet's variances. */
const carrying = (data: SheetViewData) => (data.kind === "location" ? data.carry : data.carry.length > 0);

/** A column's header sub-line and tooltip; Prev. shift difference and Variance follow the checkbox. */
function headOf(c: (typeof COLUMNS)[number], data: SheetViewData): { sub?: string; title?: string } {
  const on = carrying(data);
  if (c.key === "prevShortage") {
    const from = previousSheetsText(data.previous, data.kind === "location" ? data.title : null);
    return {
      sub: data.kind === "location" ? "difference" : on ? `taken off: ${data.carry.join(", ")}` : "difference",
      title: `Difference on ${from} (Physical − Vista closing: shortage −, excess +). Its Vista closing is this shift's Vista opening, so the same difference shows again here unless it is taken off. ${
        data.kind === "location"
          ? "Tick to take it off each variance."
          : "Taken off where a sheet's box is ticked. Tick here to take it off on every open sheet."
      }`,
    };
  }
  if (c.key === "variance" && on)
    return {
      sub: "= Physical − Vista − Prev.",
      title:
        data.kind === "location"
          ? "Formula: Physical closing − Vista closing − Prev. shift difference"
          : `Formula: Physical closing − Vista closing − Prev. shift difference of ${data.carry.join(", ")}`,
    };
  return { sub: c.sub, title: c.formula ? `Formula: ${c.formula}` : undefined };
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

/** Where Prev. shift difference comes from, when that sheet is still open (its figures can change). */
function PreviousNote({ data }: { data: SheetViewData }) {
  if (data.kind !== "location" || data.lock || data.previousLocked || data.previousOpen.length === 0) return null;
  const open = previousSheetsText(data.previousOpen, data.title);
  return (
    <p className="flex items-start gap-1.5 border-b bg-amber-50 px-3 py-1.5 text-xs text-amber-900" data-testid="closing-prev-open">
      <Clock className="mt-0.5 size-3.5 shrink-0" />
      <span>
        {open.charAt(0).toUpperCase() + open.slice(1)} {data.previousOpen.length > 1 ? "are" : "is"} not locked; previous shift differences may change.
      </span>
    </p>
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

const milli = (n: number | null) => Math.round((n ?? 0) * 1000);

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
  const flash = useContext(LiveFlash);
  /** The number of the change that just moved this figure of the row (for its highlight), or null. */
  const flashed = (f: LiveField) => flash?.cells.get(flashKey(row.name, f)) ?? null;
  // The product's name is highlighted with any of its figures (it stays in view while the table scrolls sideways).
  const rowFlashes = LIVE_FIELDS.map(flashed).filter((n): n is number => n !== null);
  const rowFlash = rowFlashes.length > 0 ? Math.max(...rowFlashes) : null;
  const base = "cursor-cell border-r border-b px-2 py-1.5 text-right sm:px-3";
  /** A cell; `flashId`: its figure just changed, so it is highlighted (not for the sticky cells: `relative` would undo `sticky`). */
  const td = (c: number, className: string | undefined, children?: ReactNode, flashId: number | null = null) => (
    <td data-r={r} data-c={c} className={cn(base, className, flashId !== null && "relative isolate", activeCol === c && ACTIVE_CELL)}>
      {flashId !== null && <FlashMark key={flashId} />}
      {children}
    </td>
  );
  const staffCell = "bg-sky-500/[0.06] text-sky-950";
  // The staff's Receipt and Rejection are checked against Vista's Received and Wastage (blank counts as 0).
  const hasUpload = data.kind === "overall" ? data.withVista : data.vistaIn;
  const receiptOff = hasUpload && (row.inReport || row.staffReceipt !== null) && milli(row.staffReceipt) !== milli(row.received);
  const rejectionOff = hasUpload && (row.inReport || row.staffRejection !== null) && milli(row.staffRejection) !== milli(row.wastage);
  const off = "font-semibold text-amber-700 underline decoration-amber-400 decoration-dotted underline-offset-2";
  /** A cell the admin can change: edited in place on an open location sheet, else shown as it is. */
  const field = (c: number, f: AdjustField, className: string | undefined, valueClassName?: string, title?: string, extra?: ReactNode) =>
    td(
      c,
      cn(className, canEdit && data.kind === "location" && "p-0 sm:p-0"),
      <>
        {canEdit && data.kind === "location" ? (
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
        )}
        {extra && <span className={cn("block", canEdit && data.kind === "location" && "px-2 pb-1.5 sm:px-3")}>{extra}</span>}
      </>,
      FIELD_FLASH[f] ? flashed(FIELD_FLASH[f]) : null,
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
        // Sticky with a z-index: already the highlight's box and stacking context.
        <>
          {rowFlash !== null && <FlashMark key={rowFlash} />}
          <span className="flex items-center gap-1.5">
            <span className={cn("h-5 w-1 shrink-0 rounded-full", BAR_TONE[tone])} aria-hidden />
            <span className="block truncate text-xs font-medium sm:text-sm" title={row.name}>
              {row.name}
            </span>
          </span>
        </>,
      )}
      {field(COL.opening, "opening", undefined)}
      {field(COL.transfers, "transfers", undefined, undefined, `Received ${q(row.received ?? 0)}`)}
      {field(COL.adjustments, "adjustments", undefined)}
      {field(COL.staffReceipt, "receipt", staffCell, cn(receiptOff && off), receiptOff ? `Vista received ${q(row.received ?? 0)}` : undefined)}
      {field(COL.complimentary, "complimentary", undefined)}
      {field(COL.wastage, "wastage", undefined)}
      {field(COL.staffRejection, "rejection", staffCell, cn(rejectionOff && off), rejectionOff ? `Vista wastage ${q(row.wastage ?? 0)}` : undefined)}
      {td(COL.total, "bg-muted/40 font-medium", <span title="Opening + Received">{q(row.total)}</span>)}
      {field(COL.sales, "sales", undefined)}
      {field(COL.vistaClosing, "vistaClosing", undefined, "font-medium")}
      {field(PHYSICAL_COL, "physical", CELL_TONE[tone], "font-semibold")}
      {td(
        COL.prevShortage,
        cn("bg-muted/40", !carrying(data) && "text-muted-foreground"),
        row.prevShortage === null ? (
          <span className="text-muted-foreground">—</span>
        ) : (
          <span
            title={carrying(data) ? "Taken off the variance" : "Not taken off the variance"}
            className={cn(carrying(data) && cn("font-medium", row.prevShortage < 0 ? "text-red-700" : "text-emerald-700"))}
          >
            {q(row.prevShortage)}
          </span>
        ),
      )}
      {td(
        COL.variance,
        CELL_TONE[tone],
        data.kind === "overall" && row.variance !== null && row.parts && row.parts.length > 0 ? (
          <VarianceBreakdown row={row} parts={row.parts} tone={tone} maxAbs={maxAbs} />
        ) : (
          <VarianceCell row={row} tone={tone} maxAbs={maxAbs} />
        ),
      )}
      {td(
        COL.physicalOpening,
        "bg-muted/40",
        row.physicalOpening === null ? (
          <span className="text-muted-foreground" title="No physical opening entered">
            —
          </span>
        ) : (
          <span className="font-medium">{q(row.physicalOpening)}</span>
        ),
        flashed("opening"),
      )}
      {td(COL.physicalVariance, CELL_TONE[physicalToneOf(row)], <PhysicalVarianceCell row={row} />)}
      {field(COL.returnToStore, "returnToStore", undefined)}
      {field(
        COL.remarks,
        "note",
        "max-w-72 text-left text-xs whitespace-normal",
        "text-foreground",
        undefined,
        (row.notCounted || row.remark || row.flags.length > 0 || receiptOff || rejectionOff) && (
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
          </>
        ),
      )}
    </tr>
  );
}

/** Shows a figure or the note as text (a note as typed, a figure in the table's format). */
const show = (v: number | string | null) => (v === null ? "" : typeof v === "string" ? v : q(v));

/** A figure the admin can change: once changed, a blue dot and the figure it replaced (the staff's or Vista's) under it. */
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
        {f.value === null ? <span className="font-normal text-muted-foreground">{field === "note" ? "" : "—"}</span> : show(f.value)}
      </span>
      {f.adjusted && ORIGIN[field] && (
        <span className="block text-[10px] leading-tight font-normal text-muted-foreground">
          {ORIGIN[field]} {f.original === null ? "blank" : show(f.original)}
        </span>
      )}
    </span>
  );
}

/** Physical variance: Short / Excess / Balanced, coloured as the Vista variance; blank without a physical opening. */
function PhysicalVarianceCell({ row }: { row: ClosingRow }) {
  const v = row.physicalVariance;
  if (v === null) return <span className="text-muted-foreground">—</span>;
  const tone = physicalToneOf(row);
  return (
    <span
      className="block font-semibold tabular-nums"
      title={`${varianceWords(v)} · Physical ${q(row.physical)} − (opening ${q(row.physicalOpening)} + received ${q(row.received ?? 0)} − sales ${q(row.sales ?? 0)} − wastage ${q(row.wastage ?? 0)})`}
      data-testid={`closing-physical-variance-${vistaKey(row.name)}`}
    >
      {tone === "even" ? "0" : signed(v)}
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
        {tone !== "even" && <span className={cn("block h-full rounded-full", BAR_TONE[tone], tone === "short" && "ml-auto")} style={{ width: `${pct}%` }} />}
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

/** "Short 1" / "Excess 2" / "Balanced" for a variance. */
const varianceWords = (v: number) => (v < 0 ? `Short ${q(-v)}` : v > 0 ? `Excess ${q(v)}` : "Balanced");

/**
 * The Overall sheet's variance: tapped or clicked (Enter on the selected cell), it shows
 * each location's share (Physical − Vista closing, less the previous shift's difference
 * where that sheet's box is ticked), which add up to the overall variance.
 */
function VarianceBreakdown({ row, parts, tone, maxAbs }: { row: ClosingRow; parts: VariancePart[]; tone: Tone; maxAbs: number }) {
  const summary = varianceSummary(parts);
  return (
    <Popover.Root>
      <Popover.Trigger
        tabIndex={-1}
        data-variance-breakdown
        data-testid={`closing-variance-${vistaKey(row.name)}`}
        aria-label={`${row.name}: ${varianceWords(row.variance!)}. ${summary}. Show by location`}
        className="-mx-1 -my-0.5 flex w-[calc(100%+0.5rem)] cursor-pointer items-center justify-end gap-1 rounded-md px-1 py-0.5 hover:bg-black/5 focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none data-[popup-open]:bg-black/10"
      >
        <Info className="size-3 shrink-0 text-muted-foreground" aria-hidden />
        <VarianceCell row={row} tone={tone} maxAbs={maxAbs} />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner side="bottom" align="end" sideOffset={6} collisionPadding={8} className="z-[60]">
          <Popover.Popup
            className="w-72 max-w-[calc(100vw-1rem)] rounded-xl bg-popover p-3 text-left text-sm text-popover-foreground shadow-lg ring-1 ring-foreground/10 outline-none"
            data-testid="closing-variance-breakdown"
          >
            <Popover.Title className="truncate text-sm font-semibold" title={row.name}>
              {row.name}
            </Popover.Title>
            <Popover.Description className="mt-0.5 text-xs font-medium text-foreground">{summary}</Popover.Description>
            <ul className="mt-2 divide-y rounded-lg border">
              {parts.map((p) => {
                const t: Tone = p.variance < 0 ? "short" : p.variance > 0 ? "excess" : "even";
                return (
                  <li key={p.location} className="flex items-start justify-between gap-3 px-2.5 py-2" data-testid="closing-variance-part">
                    <span className="min-w-0">
                      <span className="block font-medium">{p.location}</span>
                      <span className="block text-[11px] leading-snug text-muted-foreground tabular-nums">
                        Physical {p.physical === null ? "not counted" : q(p.physical)} − Vista {p.vistaClosing === null ? "blank" : q(p.vistaClosing)}
                        {p.prevShortage !== null && <> − prev. shift {q(p.prevShortage)}</>}
                      </span>
                    </span>
                    <span
                      className={cn(
                        "shrink-0 rounded-md px-1.5 py-0.5 text-xs font-semibold tabular-nums",
                        t === "short" && "bg-red-600 text-white",
                        t === "excess" && "bg-emerald-600 text-white",
                        t === "even" && "border bg-white text-foreground",
                      )}
                    >
                      {t === "even" ? "0" : signed(p.variance)}
                    </span>
                  </li>
                );
              })}
            </ul>
            <p className="mt-2 flex items-center justify-between gap-3 text-xs">
              <span className="text-muted-foreground">Overall variance</span>
              <span className="font-semibold tabular-nums">
                {signed(row.variance!)} · {varianceWords(row.variance!)}
              </span>
            </p>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

/** Where a typed value is kept on the device (Physical closing keeps its original key). */
const draftKey = (data: LocationData, row: ClosingRow, field: AdjustField) =>
  `closing:${data.date}:${data.period}:${data.sheet}:${vistaKey(row.name)}${field === "physical" ? "" : `:${field}`}`;
const fieldText = (row: ClosingRow, field: AdjustField) => {
  const { value } = rowField(row, field);
  return value === null ? "" : String(value);
};
/** The admin's change, as it is kept: null resets the figure to the staff's or Vista's. */
const toEdit = (row: ClosingRow, field: AdjustField, next: string | null): Edit | null => {
  const key = adjustmentKey(field, row.name);
  if (next === null) return { key, value: null, reset: true };
  const parsed = readFigure(field, next);
  return parsed.ok ? { key, value: parsed.value, reset: false } : null;
};
/** The figure a draft was typed over (the staff's or the admin's value); a draft for another figure is dropped. */
const draftBase = (row: ClosingRow, field: AdjustField) => `${rowField(row, field).adjusted ? "a" : "s"}:${fieldText(row, field)}`;

/**
 * A cell the admin can change, edited in place like a spreadsheet cell: a figure (sums
 * such as 1+1 or =10+2 are worked out) or, in Remarks, a note. Typed values stay on the
 * device until saved; the table shows the change and everything that follows from it at
 * once, while it saves.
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
  const apply = useContext(ApplyEdit);
  const isNote = field === "note";
  const hasDraft = useHasDraft(key, base);
  const [text, setText] = useState<string | null>(null);
  const [pending, start] = useTransition();
  useLiveHold(pending);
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
    if (next !== null && sameFigure(field, next, current)) {
      clearDraft(key);
      setText(null);
      setError(null);
      return;
    }
    const edit = toEdit(row, field, next);
    if (!edit && next !== null) {
      // Caught here at once (a letter in a figure, a sum that does not work out); the typed text stays.
      const parsed = readFigure(field, next);
      const message = parsed.ok ? "Check the value" : parsed.error;
      setError(message);
      toast.error(`${row.name}, ${FIELD_LABEL[field]}: ${message}`);
      return;
    }
    start(async () => {
      if (edit) apply(edit);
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
          inputMode={isNote ? "text" : "decimal"}
          enterKeyHint="next"
          maxLength={isNote ? NOTE_MAX : undefined}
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
          className={cn(
            "h-8 w-full rounded-md border border-primary bg-white px-2 text-sm font-semibold text-foreground ring-3 ring-primary/20 outline-none aria-invalid:border-destructive",
            isNote ? "min-w-40 text-left font-normal" : "min-w-20 text-right",
          )}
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
          <RotateCcw className="size-3" /> {RESET_LABEL[field]}
          {ORIGIN[field] && ` ${shown.original === null ? "blank" : show(shown.original)}`}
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

function SummaryTiles({ summary, filter, onFilter }: { summary: ReturnType<typeof summarize>; filter: Filter; onFilter: (f: Filter) => void }) {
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
        {tile(
          "short",
          "Shortage",
          summary.short,
          summary.short ? `−${q(summary.shortQty)}` : null,
          "border-red-200 bg-red-50 text-red-900",
          "ring-2 ring-red-400",
        )}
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
  const { canEdit } = usePermit();
  return (
    <div className="space-y-3 rounded-2xl border bg-card p-3 sm:p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-base font-semibold">
            {data.title} · {data.periodTitle}
          </h3>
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
        <div className="min-w-0 space-y-1.5 rounded-xl bg-muted/50 p-3">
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
        <div className="min-w-0 space-y-1.5 rounded-xl bg-muted/50 p-3">
          <p className="text-xs font-medium text-muted-foreground">Vista Cost of Sales report</p>
          {data.lock ? (
            <p className="flex items-center gap-1.5 text-sm">
              <CheckCircle2 className="size-4 text-success" /> {data.upload?.fileName ?? (data.vistaIn ? "From the Lobby report" : "Uploaded")}
            </p>
          ) : !canEdit ? (
            !data.upload && <p className="text-sm text-muted-foreground">{data.vistaIn ? "From the Lobby report" : "Not uploaded yet"}</p>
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

      <OpeningNote data={data} />
      <Checks data={data} />
    </div>
  );
}

/** Where the sheet's physical opening comes from, and what is still missing (Physical variance stays blank until then). */
function OpeningNote({ data }: { data: Extract<SheetViewData, { kind: "location" }> }) {
  const o = data.opening;
  if (!o) return null;
  const link = (
    <AreaLink area="opening" href={data.openingHref} className="font-medium underline underline-offset-2">
      Physical opening
    </AreaLink>
  );
  if (o.missing.length > 0)
    return (
      <p className="flex items-start gap-1.5 text-xs text-amber-800" data-testid="closing-opening-missing">
        <CircleAlert className="mt-0.5 size-3.5 shrink-0" />
        <span>
          No physical opening for {o.missing.join(" and ")}, so Physical variance is blank. Enter it in {link}.
        </span>
      </p>
    );
  return (
    <p className="flex items-start gap-1.5 text-xs text-muted-foreground" data-testid="closing-opening-note">
      <CheckCircle2 className="mt-0.5 size-3.5 shrink-0 text-success" />
      <span>
        Physical opening: {o.entered > 0 && `${o.entered} entered by the store`}
        {o.entered > 0 && o.carried > 0 && ", "}
        {o.carried > 0 && `${o.carried} carried forward from the closing count`}. {link}
      </span>
    </p>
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
        {data.receiptsEntered === 0 ? "No Vista warnings" : "No Vista warnings · Receipt & Rejection match"}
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
          description="The sheet and its Vista report become editable again. Staff counts stay closed."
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
            {summary.short} shortage{summary.short === 1 ? "" : "s"} · {summary.excess} excess · {summary.even} balanced
            {summary.adjusted > 0 && ` · ${summary.adjusted} adjusted`}. Staff counts for {data.sections.map((s) => s.name).join(" and ")} will be closed.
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
