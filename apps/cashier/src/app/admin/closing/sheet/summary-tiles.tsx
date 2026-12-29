"use client";

import { cn } from "cn";
import { summarize } from "@/lib/closing-sheet";
import { q } from "./format";
import type { Filter } from "./types";

export function SummaryTiles({ summary, filter, onFilter }: { summary: ReturnType<typeof summarize>; filter: Filter; onFilter: (f: Filter) => void }) {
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
