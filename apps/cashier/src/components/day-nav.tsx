"use client";

import type { ReactNode } from "react";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "cn";
import { addDays, formatDateLong } from "@kg/core/dates";

/**
 * Previous day, the date, next day, quick Today / Tomorrow chips and a date picker,
 * as one compact control. `go` opens another date.
 */
export function DayNav({
  date,
  today,
  min,
  max,
  go,
  tomorrow = false,
  className,
}: {
  date: string;
  today: string;
  min?: string;
  max?: string;
  go: (date: string) => void;
  /** Offer a Tomorrow chip (the roster plans ahead; openings stop at today). */
  tomorrow?: boolean;
  className?: string;
}) {
  const prev = addDays(date, -1);
  const next = addDays(date, 1);
  const canPrev = !min || prev >= min;
  const canNext = !max || next <= max;
  const relative = date === today ? "Today" : date === addDays(today, 1) ? "Tomorrow" : date === addDays(today, -1) ? "Yesterday" : null;
  const chips = [{ d: today, label: "Today" }, ...(tomorrow ? [{ d: addDays(today, 1), label: "Tomorrow" }] : [])].filter(
    (c) => (!min || c.d >= min) && (!max || c.d <= max),
  );
  return (
    <div className={cn("flex min-w-0 items-center gap-2", className)}>
      <div className="flex h-9 min-w-0 items-center rounded-lg border bg-card shadow-xs">
        <button
          type="button"
          aria-label="Previous day"
          disabled={!canPrev}
          onClick={() => go(prev)}
          className="flex h-full w-9 shrink-0 items-center justify-center rounded-l-lg text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-40"
        >
          <ChevronLeft className="size-4" />
        </button>
        <label className="relative flex h-full min-w-0 cursor-pointer items-center gap-2 border-x px-3 hover:bg-muted/60">
          <CalendarDays className="size-4 shrink-0 text-muted-foreground" aria-hidden />
          <span className="truncate text-sm font-medium" data-testid="day-nav-date">
            {formatDateLong(date)}
          </span>
          {relative && <span className="hidden shrink-0 rounded bg-primary/10 px-1.5 text-[11px] font-medium text-primary sm:inline">{relative}</span>}
          <input
            type="date"
            aria-label="Pick a date"
            value={date}
            min={min}
            max={max}
            onChange={(e) => e.target.value && go(e.target.value)}
            onClick={(e) => (e.currentTarget as HTMLInputElement & { showPicker?: () => void }).showPicker?.()}
            className="absolute inset-0 cursor-pointer opacity-0"
          />
        </label>
        <button
          type="button"
          aria-label="Next day"
          disabled={!canNext}
          onClick={() => go(next)}
          className="flex h-full w-9 shrink-0 items-center justify-center rounded-r-lg text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-40"
        >
          <ChevronRight className="size-4" />
        </button>
      </div>
      {chips.length > 0 && (
        <div className="hidden h-9 items-center gap-0.5 rounded-lg border bg-card p-0.5 shadow-xs sm:flex">
          {chips.map((c) => (
            <button
              key={c.d}
              type="button"
              onClick={() => go(c.d)}
              aria-current={date === c.d ? "date" : undefined}
              className={cn(
                "h-full rounded-md px-2.5 text-xs font-medium",
                date === c.d ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground",
              )}
            >
              {c.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** A two-or-more option switch (Morning / Evening, One day / Plan dates). */
export function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
  className,
  size = "md",
}: {
  value: T;
  options: { value: T; label: ReactNode; badge?: ReactNode; testId?: string }[];
  onChange: (value: T) => void;
  label: string;
  className?: string;
  size?: "sm" | "md";
}) {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className={cn("inline-flex items-center gap-0.5 rounded-lg border bg-muted/70 p-0.5", size === "md" ? "h-9" : "h-8", className)}
    >
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={on}
            data-testid={o.testId}
            onClick={() => onChange(o.value)}
            className={cn(
              "flex h-full flex-1 items-center justify-center gap-1.5 rounded-md px-3 text-sm font-medium whitespace-nowrap transition-colors",
              on ? "bg-card text-foreground shadow-sm ring-1 ring-border" : "text-muted-foreground hover:text-foreground",
            )}
          >
            {o.label}
            {o.badge}
          </button>
        );
      })}
    </div>
  );
}
