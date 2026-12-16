import { cn } from "cn"
import { Skeleton } from "@/components/ui/skeleton"

/** Shared wrapper: announces loading to screen readers once. */
function Loading({ className, children }: { className?: string; children: React.ReactNode }) {
  return (
    <div role="status" aria-busy="true" aria-live="polite" className={className}>
      <span className="sr-only">Loading…</span>
      {children}
    </div>
  )
}

// Fixed widths (not random) so server and browser render the same placeholder.
const CELL_WIDTHS = ["w-24", "w-40", "w-16", "w-28", "w-20", "w-32"]

/** A card holding a toolbar and a table: the shape of most admin screens. */
export function TableSkeleton({ rows = 8, columns = 5, className }: { rows?: number; columns?: number; className?: string }) {
  return (
    <Loading className={cn("overflow-hidden rounded-2xl border bg-card", className)}>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b p-4">
        <div className="space-y-2">
          <Skeleton className="h-4 w-40" />
          <Skeleton className="h-3 w-56 max-w-full" />
        </div>
        <div className="flex gap-2">
          <Skeleton className="h-9 w-24 rounded-lg" />
          <Skeleton className="h-9 w-28 rounded-lg" />
        </div>
      </div>
      <div className="flex gap-6 border-b bg-muted/40 px-4 py-3">
        {Array.from({ length: columns }, (_, c) => (
          <Skeleton key={c} className={cn("h-3", c === 0 ? "w-28" : "w-16", c >= 3 && "hidden sm:block")} />
        ))}
      </div>
      <div className="divide-y">
        {Array.from({ length: rows }, (_, r) => (
          <div key={r} className="flex items-center gap-6 px-4 py-3.5">
            {Array.from({ length: columns }, (_, c) => (
              <Skeleton
                key={c}
                className={cn("h-3.5", CELL_WIDTHS[(r + c) % CELL_WIDTHS.length], c >= 3 && "hidden sm:block")}
              />
            ))}
          </div>
        ))}
      </div>
    </Loading>
  )
}

/** A card of labelled fields: settings-style screens. */
export function FormSkeleton({ fields = 5, className }: { fields?: number; className?: string }) {
  return (
    <Loading className={cn("space-y-5 rounded-2xl border bg-card p-5", className)}>
      <Skeleton className="h-4 w-44" />
      {Array.from({ length: fields }, (_, i) => (
        <div key={i} className="grid gap-2">
          <Skeleton className="h-3 w-28" />
          <Skeleton className="h-9 w-full max-w-md rounded-lg" />
        </div>
      ))}
      <Skeleton className="h-9 w-28 rounded-lg" />
    </Loading>
  )
}

/** A grid of summary cards: dashboards and section pickers. */
export function CardGridSkeleton({ cards = 4, className }: { cards?: number; className?: string }) {
  return (
    <Loading className={cn("grid gap-4 sm:grid-cols-2 xl:grid-cols-4", className)}>
      {Array.from({ length: cards }, (_, i) => (
        <div key={i} className="space-y-4 rounded-2xl border bg-card p-5">
          <div className="flex items-center justify-between">
            <Skeleton className="h-4 w-24" />
            <Skeleton className="size-8 rounded-lg" />
          </div>
          <Skeleton className="h-8 w-20" />
          <div className="space-y-2">
            <Skeleton className="h-3 w-full" />
            <Skeleton className="h-3 w-4/5" />
            <Skeleton className="h-3 w-3/5" />
          </div>
        </div>
      ))}
    </Loading>
  )
}
