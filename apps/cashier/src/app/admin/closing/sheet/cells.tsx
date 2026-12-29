"use client";

import { cn } from "cn";
import { ArrowDown, ArrowUp, Check, Info } from "lucide-react";
import { type AdjustField, type ClosingRow, physicalToneOf, rowField, type Tone, type VariancePart, varianceSummary } from "@/lib/closing-sheet";
import { vistaKey } from "@/lib/vista-products";
import { Popover } from "@base-ui/react/popover";
import { BAR_TONE, ORIGIN } from "./columns";
import { q, show, signed, varianceWords } from "./format";

/** A figure the admin can change: once changed, a blue dot and the figure it replaced (the staff's or Vista's) under it. */
export function FieldValue({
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
export function PhysicalVarianceCell({ row }: { row: ClosingRow }) {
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

export function VarianceCell({ row, tone, maxAbs }: { row: ClosingRow; tone: Tone; maxAbs: number }) {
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

/**
 * The Overall sheet's variance: tapped or clicked (Enter on the selected cell), it shows
 * each location's share (Physical − Vista closing, less the previous shift's difference
 * where that sheet's box is ticked), which add up to the overall variance.
 */
export function VarianceBreakdown({ row, parts, tone, maxAbs }: { row: ClosingRow; parts: VariancePart[]; tone: Tone; maxAbs: number }) {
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
