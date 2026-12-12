"use client";

import { Fragment, useMemo, useRef, useState, useTransition, type ReactNode } from "react";
import { toast } from "sonner";
import {
  ArrowDown,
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
  RotateCcw,
  Search,
} from "lucide-react";
import { cn } from "cn";
import { adjustPhysical, lockClosingSheet, unlockClosingSheet } from "@/actions/closing";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { Button, buttonVariants } from "@/components/ui/button";
import { useAction } from "@/hooks/use-action";
import { type ClosingRow, summarize, type Tone, toneOf } from "@/lib/closing-sheet";
import type { DayStatus } from "@/lib/constants";
import { clearDraft, loadDraft, saveDraft, useHasDraft } from "@/lib/drafts";
import { formatQuantity } from "@/lib/quantity";
import type { ReceiptDiff, VistaPeriod } from "@/lib/vista-period";
import { vistaKey } from "@/lib/vista-products";
import { VarianceChart } from "../stock-charts";
import { VistaUpload } from "../vista-upload";

type Base = { date: string; period: VistaPeriod; periodTitle: string; hours: string; rows: ClosingRow[]; downloadHref: string };

export type SheetViewData =
  | (Base & {
      kind: "location";
      sheet: "gold" | "lobby-lounge";
      title: string;
      ready: boolean;
      waitingFor: string[];
      notClosed: string[];
      staffNames: string[];
      sections: { name: string; slug: string; status: DayStatus }[];
      upload: { fileName: string; at: string; by: string | null } | null;
      lock: { at: string; by: string | null } | null;
      receiptDiffs: ReceiptDiff[];
      receiptsEntered: number;
    })
  | (Base & {
      kind: "overall";
      locked: boolean;
      withVista: boolean;
      ready: boolean;
      locations: { key: string; title: string; uploaded: boolean; ready: boolean; locked: boolean; href: string }[];
    });

type Filter = "all" | Tone | "adjusted";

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
 * The Stock Closing table of one sheet: every product with its Vista figures, the
 * physical closing (editable until locked) and the variance, coloured red / white /
 * green. Above it: staff counts, the Vista upload, the summary and the actions.
 */
export function ClosingSheetView({ data }: { data: SheetViewData }) {
  const [filter, setFilter] = useState<Filter>("all");
  const [search, setSearch] = useState("");
  const summary = useMemo(() => summarize(data.rows), [data.rows]);
  const editable = data.kind === "location" && !data.lock;
  const locked = data.kind === "location" ? data.lock !== null : data.locked;

  const visible = data.rows.filter((r) => {
    if (search && !r.name.toLowerCase().includes(search.trim().toLowerCase())) return false;
    if (filter === "all") return true;
    if (filter === "adjusted") return r.adjusted;
    return toneOf(r) === filter;
  });
  const variance = data.rows.filter((r) => r.variance !== null).map((r) => ({ name: r.name, variance: r.variance! }));
  const maxAbs = Math.max(0, ...variance.map((v) => Math.abs(v.variance)));

  return (
    <section className="space-y-4" data-testid="closing-sheet">
      {data.kind === "location" ? <LocationHeader data={data} /> : <OverallHeader data={data} />}

      <SummaryTiles summary={summary} filter={filter} onFilter={setFilter} />

      <div className="overflow-hidden rounded-2xl border bg-card">
        {/* Toolbar */}
        <div className="flex flex-wrap items-center gap-2 border-b p-2 sm:p-3">
          <label className="relative flex min-w-0 flex-1 items-center sm:max-w-56">
            <Search className="pointer-events-none absolute left-2.5 size-4 text-muted-foreground" aria-hidden />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Find product"
              aria-label="Find product"
              className="h-8 w-full rounded-lg border border-input bg-background pr-2 pl-8 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
            />
          </label>
          <Legend className="hidden lg:flex" />
          <div className="ml-auto flex flex-wrap gap-2">
            <a href={data.downloadHref} className={buttonVariants({ variant: "outline" })} data-testid="closing-download">
              <Download /> Download sheet
            </a>
            {data.kind === "location" && <LockButton data={data} />}
          </div>
        </div>

        {editable && (
          <p className="border-b bg-primary/5 px-3 py-1.5 text-xs text-muted-foreground">
            Tap a <span className="font-medium text-foreground">Physical closing</span> value to change it. Staff counts stay as they
            were counted; your changes show a blue dot.
          </p>
        )}

        {/* The table: the header and the product column stay in view while scrolling. */}
        <div className="max-h-[70dvh] overflow-auto overscroll-contain">
          <table className="w-full min-w-max border-separate border-spacing-0 text-sm tabular-nums">
            <thead className="sticky top-0 z-20 text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
              <tr>
                <Th className="sticky left-0 z-30 hidden w-10 text-center sm:table-cell">Sl.</Th>
                <Th className="sticky left-0 z-30 min-w-32 text-left sm:left-10 sm:min-w-44">Item description</Th>
                {COLUMNS.map((c) => (
                  <Th key={c.key} sub={c.sub} className={cn(c.staff && "bg-sky-100/95 text-sky-900", c.className)}>
                    {c.label}
                  </Th>
                ))}
              </tr>
            </thead>
            <tbody>
              {groupRows(visible).map(({ group, rows }) => (
                <Fragment key={group}>
                  <tr>
                    <td colSpan={COLUMNS.length + 2} className="sticky left-0 border-b bg-muted px-3 py-1 text-xs font-semibold text-muted-foreground">
                      {group}
                    </td>
                  </tr>
                  {rows.map((row) => (
                    <Row key={row.name} row={row} data={data} editable={editable} maxAbs={maxAbs} />
                  ))}
                </Fragment>
              ))}
              {visible.length === 0 && (
                <tr>
                  <td colSpan={COLUMNS.length + 2} className="px-3 py-10 text-center text-sm text-muted-foreground">
                    No products match.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 border-t px-3 py-2 text-xs text-muted-foreground">
          <Legend />
          <span>
            {visible.length} of {data.rows.length} products
            {locked && (
              <>
                {" "}
                · <Lock className="inline size-3" /> locked
              </>
            )}
          </span>
        </div>
      </div>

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
 * The table's columns after Sl. No and Item description: every column of the
 * downloaded Stock Closing Sheet, in its order, with Vista's Receipt, Transfers and
 * Adjustments (which add up to Received) and the staff's Receipt and Rejection beside
 * the figures they are checked against.
 */
const COLUMNS: { key: string; label: string; sub?: string; staff?: boolean; className?: string }[] = [
  { key: "opening", label: "Opening", sub: "stock" },
  { key: "receipt", label: "Receipt", sub: "Vista" },
  { key: "transfers", label: "Transfers", sub: "Vista" },
  { key: "adjustments", label: "Adjustments", sub: "Vista" },
  { key: "received", label: "Received", sub: "total" },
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

function Th({ children, className, sub }: { children: ReactNode; className?: string; sub?: string }) {
  return (
    <th className={cn("border-b bg-muted/95 px-2 py-1.5 text-right align-bottom whitespace-nowrap backdrop-blur sm:px-3", className)}>
      <span className="block leading-tight">{children}</span>
      {sub && <span className="block text-[10px] leading-tight font-normal normal-case opacity-80">{sub}</span>}
    </th>
  );
}

const milli = (n: number | null) => Math.round((n ?? 0) * 1000);
/** The sheet's Total (H = Opening + Received): blank when the row has no Vista figures. */
const totalOf = (r: ClosingRow) =>
  [r.opening, r.received, r.wastage, r.sales].every((v) => v === null) ? null : (milli(r.opening) + milli(r.received)) / 1000;

function Row({ row, data, editable, maxAbs }: { row: ClosingRow; data: SheetViewData; editable: boolean; maxAbs: number }) {
  const tone = toneOf(row);
  const cell = "border-b px-2 py-1.5 text-right sm:px-3";
  const vista = (n: number | null) => (row.inReport ? q(n) : "");
  const staffCell = "bg-sky-500/[0.06] text-sky-950";
  // The staff's Receipt and Rejection are checked against Vista's Received and Wastage (blank counts as 0).
  const hasUpload = data.kind === "overall" ? data.withVista : data.upload !== null;
  const receiptOff = hasUpload && (row.inReport || row.staffReceipt !== null) && milli(row.staffReceipt) !== milli(row.received);
  const rejectionOff = hasUpload && (row.inReport || row.staffRejection !== null) && milli(row.staffRejection) !== milli(row.wastage);
  const off = "font-semibold text-amber-700 underline decoration-amber-400 decoration-dotted underline-offset-2";
  return (
    <tr className={cn(ROW_TONE[tone], "group/row")} data-tone={tone} data-testid={`closing-row-${vistaKey(row.name)}`}>
      <td className={cn(cell, ROW_TONE[tone], "sticky left-0 z-10 hidden text-center text-xs text-muted-foreground sm:table-cell")}>{row.slNo}</td>
      <td className={cn(cell, ROW_TONE[tone], "sticky left-0 z-10 max-w-32 text-left sm:left-10 sm:max-w-60")}>
        <span className="flex items-center gap-1.5">
          <span className={cn("h-5 w-1 shrink-0 rounded-full", BAR_TONE[tone])} aria-hidden />
          <span className="block truncate text-xs font-medium sm:text-sm" title={row.name}>
            {row.name}
          </span>
        </span>
      </td>
      <td className={cell}>{vista(row.opening)}</td>
      <td className={cell}>{vista(row.receipt)}</td>
      <td className={cell}>{vista(row.transfers)}</td>
      <td className={cell}>{vista(row.adjustments)}</td>
      <td className={cn(cell, "font-medium")}>{vista(row.received)}</td>
      <td className={cn(cell, staffCell)}>
        <span className={cn(receiptOff && off)} title={receiptOff ? `Vista received ${q(row.received ?? 0)}` : undefined}>
          {q(row.staffReceipt)}
        </span>
      </td>
      <td className={cell} />
      <td className={cell}>{vista(row.wastage)}</td>
      <td className={cn(cell, staffCell)}>
        <span className={cn(rejectionOff && off)} title={rejectionOff ? `Vista wastage ${q(row.wastage ?? 0)}` : undefined}>
          {q(row.staffRejection)}
        </span>
      </td>
      <td className={cell}>{q(totalOf(row))}</td>
      <td className={cell}>{vista(row.sales)}</td>
      <td className={cn(cell, "font-medium")}>{row.inReport ? q(row.vistaClosing) : <span className="text-muted-foreground">—</span>}</td>
      <td className={cn(cell, CELL_TONE[tone], "p-0 sm:p-0")}>
        {editable && data.kind === "location" ? (
          <PhysicalCell row={row} data={data} />
        ) : (
          <PhysicalValue row={row} className="px-2 py-1.5 sm:px-3" />
        )}
      </td>
      <td className={cn(cell, CELL_TONE[tone])}>
        <VarianceCell row={row} tone={tone} maxAbs={maxAbs} />
      </td>
      <td className={cell} />
      <td className={cn(cell, "max-w-72 text-left text-xs whitespace-normal")}>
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
      </td>
    </tr>
  );
}

function PhysicalValue({ row, className }: { row: ClosingRow; className?: string }) {
  return (
    <span className={cn("block", className)}>
      <span className="inline-flex items-center gap-1 font-semibold">
        {row.adjusted && <span className="size-1.5 rounded-full bg-primary" title="Changed by you" />}
        {row.physical === null ? <span className="font-normal text-muted-foreground">—</span> : q(row.physical)}
      </span>
      {row.adjusted && (
        <span className="block text-[10px] leading-tight font-normal text-muted-foreground">staff {q(row.staff)}</span>
      )}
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

/** The editable Physical Closing cell. Typed values stay on the device until saved. */
function PhysicalCell({ row, data }: { row: ClosingRow; data: Extract<SheetViewData, { kind: "location" }> }) {
  const key = `closing:${data.date}:${data.period}:${data.sheet}:${vistaKey(row.name)}`;
  const current = row.physical === null ? "" : String(row.physical);
  const base = `${row.adjusted ? "a" : "s"}:${current}`;
  const hasDraft = useHasDraft(key, base);
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const open = editing || hasDraft;
  const value = text ?? loadDraft<string>(key, base) ?? current;
  const target = { date: data.date, period: data.period, sheet: data.sheet, product: row.name };

  const close = () => {
    clearDraft(key);
    setEditing(false);
    setText(null);
    setError(null);
  };
  const save = (next: string | null, moveOn = false) => {
    if (next !== null && next.trim() === current) {
      close();
      if (moveOn) focusNext(row.slNo);
      return;
    }
    start(async () => {
      try {
        const res = await adjustPhysical({ ...target, value: next });
        if (res.ok) {
          close();
          if (moveOn) focusNext(row.slNo);
        } else {
          setError(res.error);
          toast.error(res.error);
        }
      } catch {
        toast.error("Could not reach the server. Check your connection and try again.");
      }
    });
  };

  if (!open) {
    return (
      <button
        type="button"
        data-physical={row.slNo}
        onClick={() => {
          setEditing(true);
          requestAnimationFrame(() => input.current?.select());
        }}
        className="group/cell block w-full cursor-text px-2 py-1.5 text-right outline-none hover:bg-black/[0.03] focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset sm:px-3"
        aria-label={`Physical closing of ${row.name}: ${row.physical === null ? "blank" : q(row.physical)}. Change`}
      >
        <PhysicalValue row={row} className="border-b border-dashed border-current/25 group-hover/cell:border-current/60" />
      </button>
    );
  }

  return (
    <div className="space-y-1 px-1.5 py-1">
      <div className="relative">
        <input
          ref={input}
          autoFocus
          inputMode="decimal"
          enterKeyHint="next"
          value={value}
          disabled={pending}
          aria-label={`Physical closing of ${row.name}`}
          aria-invalid={error ? true : undefined}
          onChange={(e) => {
            setText(e.target.value);
            setError(null);
            saveDraft(key, e.target.value, base);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              save(value, true);
            } else if (e.key === "Escape") {
              e.preventDefault();
              close();
            }
          }}
          onBlur={() => {
            if (!pending) save(value);
          }}
          className="h-8 w-full min-w-20 rounded-md border border-primary bg-white px-2 text-right text-sm font-semibold text-foreground ring-3 ring-primary/20 outline-none aria-invalid:border-destructive"
        />
        {pending && <Loader2 className="absolute top-2 left-1.5 size-4 animate-spin text-primary" />}
      </div>
      {error && <p className="text-left text-[11px] leading-tight text-destructive">{error}</p>}
      {row.adjusted && (
        <button
          type="button"
          className="flex w-full items-center justify-end gap-1 text-[11px] font-medium text-primary"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => save(null)}
          disabled={pending}
        >
          <RotateCcw className="size-3" /> Staff count {q(row.staff)}
        </button>
      )}
    </div>
  );
}

function focusNext(slNo: number) {
  requestAnimationFrame(() => {
    const cells = [...document.querySelectorAll<HTMLButtonElement>("button[data-physical]")];
    const next = cells.find((c) => Number(c.dataset.physical) > slNo);
    next?.click();
  });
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

function SectionChip({ name, status }: { name: string; status: DayStatus }) {
  const done = status === "COMPLETED" || status === "CLOSED";
  const Icon = status === "CLOSED" ? Lock : done ? CheckCircle2 : status === "OPENING_COMPLETED" ? Clock : CircleDashed;
  return (
    <span
      className={cn(
        "inline-flex h-7 items-center gap-1 rounded-full border px-2.5 text-xs font-medium",
        done ? "border-success/30 bg-success/10 text-success" : "border-border bg-muted text-muted-foreground",
      )}
    >
      <Icon className="size-3.5" aria-hidden />
      {name}
      <span className="font-normal opacity-80">{status === "CLOSED" ? "closed" : done ? "submitted" : "counting"}</span>
    </span>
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
            Vista report {data.hours} · against the {data.period === "morning" ? "morning" : "evening"} closing count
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
              <SectionChip key={s.slug} name={s.name} status={s.status} />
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
          <p className="text-xs font-medium text-muted-foreground">Vista Cost of Sales report ({data.hours})</p>
          {data.lock ? (
            <p className="flex items-center gap-1.5 text-sm">
              <CheckCircle2 className="size-4 text-success" /> {data.upload?.fileName ?? "Uploaded"}
            </p>
          ) : (
            <VistaUpload
              date={data.date}
              period={data.period}
              sheet={data.sheet}
              label={data.sheet === "gold" ? "Gold" : "Lobby + Lounge"}
              uploaded={Boolean(data.upload)}
            />
          )}
          {data.upload && (
            <p className="truncate text-xs text-muted-foreground" title={data.upload.fileName}>
              {data.upload.fileName} · {data.upload.at}
              {data.upload.by && ` · ${data.upload.by}`}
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
  if (!data.upload) return null;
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
            Gold and Lobby + Lounge added together. Change values in their own tabs.
          </p>
        </div>
        {data.locked && (
          <span className="inline-flex items-center gap-1.5 rounded-full border border-success/30 bg-success/10 px-2.5 py-1 text-xs font-medium text-success">
            <Lock className="size-3.5" /> Both locked
          </span>
        )}
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        {data.locations.map((l) => (
          <a key={l.key} href={l.href} className="flex items-center justify-between gap-2 rounded-xl bg-muted/50 p-3 text-sm hover:bg-muted">
            <span className="font-medium">{l.title}</span>
            <span className="flex flex-wrap justify-end gap-1.5 text-xs">
              <Pill ok={l.ready}>{l.ready ? "Counts in" : "Counting"}</Pill>
              <Pill ok={l.uploaded}>{l.uploaded ? "Vista in" : "No Vista"}</Pill>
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
        <p className="text-xs text-muted-foreground">Vista columns fill in once both Vista reports are uploaded.</p>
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
          description="You can change values and replace the Vista report again. The staff counts stay closed; reopen a count from its page if staff need to edit it."
          confirmLabel="Unlock"
          pending={unlock.pending}
          onConfirm={async () => {
            if (await unlock.run()) setOpen(false);
          }}
        />
      </>
    );
  }

  const blocked = !data.upload
    ? "Upload the Vista report first"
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
            {summary.adjusted > 0 && `, ${summary.adjusted} value${summary.adjusted === 1 ? "" : "s"} changed by you`}. The sheet is kept exactly as
            shown, the Vista report can no longer be replaced, and the staff counts of {data.sections.map((s) => s.name).join(" and ")} are closed so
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
