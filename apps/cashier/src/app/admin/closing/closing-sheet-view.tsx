"use client";

import { type ReactNode, useEffect, useMemo, useOptimistic, useState } from "react";
import { cn } from "cn";
import { ArrowRight, BarChart3, CheckCircle2, CircleAlert, CircleDashed, Clock, Download, Lock, LockOpen, Maximize2, Minimize2, Search } from "lucide-react";
import Link from "next/link";
import { createPortal } from "react-dom";
import { lockClosingSheet, setClosingCarry, setOverallCarry, unlockClosingSheet } from "@/actions/closing";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { AreaLink, usePermit } from "@/components/permit";
import { useAction } from "@/hooks/use-action";
import { addFlash, type Flash, FLASH_MS, liveChanges } from "@/lib/closing-live";
import { type Adjustments, changedByAdmin, type ClosingRow, computeRow, summarize, toneOf, withShortage } from "@/lib/closing-sheet";
import type { DayStatus } from "@/lib/constants";
import { previousSheetsText } from "@/lib/operation-mode";
import { formatDateLong } from "@kg/core/dates";
import { Button, buttonVariants } from "@kg/ui/button";
import { VarianceChart } from "../stock-charts";
import { VistaUpload } from "../vista-upload";
import { ApplyEdit, CarryToggle, LiveFlash } from "./sheet/contexts";
import { q } from "./sheet/format";
import { Grid } from "./sheet/grid";
import { type ActiveCell, type Edit, type Filter, sheetTitle, type SheetViewData } from "./sheet/types";

export type { SheetViewData } from "./sheet/types";

const FILTERS: { key: Filter; label: string }[] = [
  { key: "all", label: "All products" },
  { key: "short", label: "Shortage" },
  { key: "even", label: "Balanced" },
  { key: "excess", label: "Excess" },
  { key: "none", label: "Not compared" },
  { key: "adjusted", label: "Changed by you" },
];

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

const NO_ADJUSTMENTS: Adjustments = {};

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
