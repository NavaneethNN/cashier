"use client";

import type { ReactNode } from "react";
import { ArrowUpDown, ChevronDown, X } from "lucide-react";
import { cn } from "cn";
import { type Only, type Sort, SORTS } from "@/lib/menu-layout";
import { formatRupeesShort } from "@kg/core/cash";
import { VegMark } from "./veg-mark";

/** The filter chips under the circles: Sort (opens its sheet), Veg, Non-veg and "Under ₹…". */
export function FilterChips({
  sort,
  onSort,
  mixed,
  only,
  onOnly,
  under,
  budget,
  onBudget,
}: {
  sort: Sort;
  /** Opens the Sort sheet. */
  onSort: () => void;
  /** The menu has veg and non-veg items. */
  mixed: boolean;
  only: Only;
  onOnly: (only: Only) => void;
  /** The budget line, if one helps. */
  under: number | null;
  budget: boolean;
  onBudget: (budget: boolean) => void;
}) {
  return (
    <div className="no-scrollbar mt-4 flex gap-2 overflow-x-auto px-4 pb-1" role="group" aria-label="Filters">
      <Chip on={sort !== "menu"} onClick={onSort} testId="guest-sort">
        <ArrowUpDown className="size-4" /> {sort === "menu" ? "Sort" : SORTS.find((s) => s.key === sort)!.label}
        <ChevronDown className="size-4" />
      </Chip>
      {mixed && (
        <>
          <Chip on={only === "veg"} onClick={() => onOnly(only === "veg" ? "all" : "veg")} testId="guest-filter-veg">
            <VegMark veg /> Veg
          </Chip>
          <Chip on={only === "nonveg"} onClick={() => onOnly(only === "nonveg" ? "all" : "nonveg")} testId="guest-filter-nonveg">
            <VegMark veg={false} /> Non-veg
          </Chip>
        </>
      )}
      {under && (
        <Chip on={budget} onClick={() => onBudget(!budget)} testId="guest-filter-budget">
          Under {formatRupeesShort(under)}
        </Chip>
      )}
    </div>
  );
}

function Chip({ on, onClick, testId, children }: { on: boolean; onClick: () => void; testId: string; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={cn(
        "press flex h-10 shrink-0 items-center gap-1.5 rounded-xl px-3.5 text-[15px] font-semibold whitespace-nowrap",
        on ? "bg-primary/18 text-(--highlight) ring-1 ring-primary/70" : "raised text-foreground/90",
      )}
      data-testid={testId}
    >
      {children}
      {on && testId !== "guest-sort" && <X className="size-4" aria-hidden />}
    </button>
  );
}
