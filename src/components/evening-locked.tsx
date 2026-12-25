import Link from "next/link";
import { ArrowRight, Hourglass } from "lucide-react";
import { AutoRefresh } from "@/components/auto-refresh";
import type { GateSection } from "@/lib/evening-gate";

/**
 * Shown to staff while the Evening closing waits for the Morning closings: which sections
 * are still pending, with a link to the Morning closing of each one the person counts (an
 * Evening shift may fill a missing one). Checks again every few seconds, so it opens by
 * itself once the last Morning closing is submitted.
 */
export function EveningLocked({
  pending,
  mine,
  compact = false,
}: {
  pending: GateSection[];
  /** Slugs of the sections this person counts today (they get a link to its Morning closing). */
  mine: readonly string[];
  /** On the home page: a smaller card. */
  compact?: boolean;
}) {
  return (
    <section
      className="space-y-3 rounded-2xl border border-warning/40 bg-warning/10 p-4"
      data-testid="evening-locked"
      aria-live="polite"
    >
      <AutoRefresh seconds={compact ? 15 : 5} />
      <div className="flex items-start gap-3">
        <Hourglass className="mt-0.5 size-5 shrink-0 text-warning" aria-hidden />
        <div className="min-w-0">
          <p className="font-medium">Evening closing opens after the morning closings</p>
          <p className="text-sm text-muted-foreground">
            {compact
              ? "It opens on its own once every section has submitted its morning closing."
              : "Every section's morning closing has to be submitted first. This page opens on its own as soon as the last one is in."}
          </p>
        </div>
      </div>
      {pending.length > 0 && (
        <ul className="grid gap-1.5" aria-label="Morning closing still pending">
          {pending.map((s) => (
            <li key={s.id}>
              {mine.includes(s.slug) ? (
                <Link
                  href={`/staff/${s.slug}?shift=morning`}
                  className="flex h-11 items-center justify-between gap-2 rounded-xl border bg-card px-3 text-sm font-medium text-primary hover:bg-muted/50"
                  data-testid={`pending-${s.slug}`}
                >
                  <span>{s.name}: morning closing pending</span>
                  <span className="inline-flex items-center gap-1">
                    Count it <ArrowRight className="size-4" aria-hidden />
                  </span>
                </Link>
              ) : (
                <p className="flex h-11 items-center rounded-xl border bg-card/60 px-3 text-sm" data-testid={`pending-${s.slug}`}>
                  {s.name}: morning closing pending
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
