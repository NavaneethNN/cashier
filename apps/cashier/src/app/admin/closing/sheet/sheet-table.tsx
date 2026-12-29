"use client";

import { cn } from "cn";
import { Clock, Download, Lock, Maximize2, Minimize2, Search } from "lucide-react";
import { usePermit } from "@/components/permit";
import type { ClosingRow } from "@/lib/closing-sheet";
import { previousSheetsText } from "@/lib/operation-mode";
import { formatDateLong } from "@kg/core/dates";
import { Button, buttonVariants } from "@kg/ui/button";
import { Grid } from "./grid";
import { LockButton } from "./lock-button";
import { type ActiveCell, type Filter, sheetTitle, type SheetViewData } from "./types";

const FILTERS: { key: Filter; label: string }[] = [
  { key: "all", label: "All products" },
  { key: "short", label: "Shortage" },
  { key: "even", label: "Balanced" },
  { key: "excess", label: "Excess" },
  { key: "none", label: "Not compared" },
  { key: "adjusted", label: "Changed by you" },
];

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
export function SheetTable({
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
