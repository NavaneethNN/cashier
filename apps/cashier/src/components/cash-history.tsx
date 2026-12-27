import Link from "next/link";
import { CalendarRange } from "lucide-react";
import { cn } from "cn";
import { CashStatusBadge, OutcomeBadge } from "@/components/cash";
import { SubmitButton } from "@/components/submit-button";
import { Input } from "@kg/ui/input";
import { Label } from "@kg/ui/label";
import { formatRupees } from "@kg/core/cash";
import { type HistoryDay, type HistoryRange, type HistorySummary, lockedResult } from "@/lib/cash-history";
import { formatDate, formatDateLong, MAX_RANGE_DAYS } from "@kg/core/dates";
import { toQuery } from "@/lib/search-params";

/**
 * Pieces of the cash closing history pages (staff, duty officer, admin). Filters
 * are links and a plain GET form, so every view works without JavaScript and can
 * be bookmarked.
 */

const CHIPS = [
  { preset: "today", label: "Today" },
  { preset: "yesterday", label: "Yesterday" },
  { preset: "month", label: "This month" },
  { preset: "last-month", label: "Last month" },
] as const;

/** Today / Yesterday / This month / Last month chips, and a From–To form for any dates (one day: the same date twice). */
export function RangePicker({
  path,
  range,
  keep = {},
}: {
  path: string;
  range: HistoryRange;
  /** Other filters to keep (e.g. the person on the admin page). */
  keep?: Record<string, string | undefined>;
}) {
  return (
    <div className="space-y-3" data-testid="history-range">
      <div className="flex flex-wrap gap-2">
        {CHIPS.map((c) => {
          const active = range.preset === c.preset;
          return (
            <Link
              key={c.preset}
              href={`${path}${toQuery({ ...keep, range: c.preset === "month" ? undefined : c.preset })}`}
              aria-current={active ? "page" : undefined}
              className={cn(
                "inline-flex h-9 items-center rounded-full border px-3.5 text-sm font-medium transition-colors",
                active ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:bg-muted",
              )}
              data-testid={`range-${c.preset}`}
            >
              {c.label}
            </Link>
          );
        })}
      </div>
      <form method="get" action={path} className="flex flex-wrap items-end gap-3 rounded-xl border bg-card p-3">
        {Object.entries(keep).map(([k, v]) => (v ? <input key={k} type="hidden" name={k} value={v} /> : null))}
        <input type="hidden" name="range" value="custom" />
        <div className="grid gap-1.5">
          <Label htmlFor="h-from" className="text-xs text-muted-foreground">
            From
          </Label>
          <Input key={range.from} id="h-from" type="date" name="from" defaultValue={range.from} className="h-9 w-40" required />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="h-to" className="text-xs text-muted-foreground">
            To
          </Label>
          <Input key={range.to} id="h-to" type="date" name="to" defaultValue={range.to} className="h-9 w-40" required />
        </div>
        <SubmitButton size="lg" variant="secondary">
          <CalendarRange /> Show
        </SubmitButton>
      </form>
      {range.clamped && (
        <p className="text-xs text-muted-foreground">
          A range can cover up to {MAX_RANGE_DAYS} days, so this shows the last {MAX_RANGE_DAYS} days up to {formatDate(range.to)}.
        </p>
      )}
    </div>
  );
}

/** The range's totals: shortage, excess and net over locked days, and what is still waiting. */
export function HistorySummaryCards({ summary: s, own = false }: { summary: HistorySummary; own?: boolean }) {
  return (
    <section className="space-y-2" data-testid="history-summary">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Stat label="Overall" testId="history-net">
          {s.locked > 0 ? <OutcomeBadge diff={s.net} className="h-7 text-sm" /> : <span className="text-sm text-muted-foreground">No locked day</span>}
        </Stat>
        <Stat label={`Shortage · ${s.shortDays} ${s.shortDays === 1 ? "day" : "days"}`} testId="history-shortage">
          <span className={cn("text-lg font-semibold tabular-nums", s.shortage > 0 && "text-destructive")}>{formatRupees(s.shortage)}</span>
        </Stat>
        <Stat label={`Excess · ${s.excessDays} ${s.excessDays === 1 ? "day" : "days"}`} testId="history-excess">
          <span className={cn("text-lg font-semibold tabular-nums", s.excess > 0 && "text-warning")}>{formatRupees(s.excess)}</span>
        </Stat>
        <Stat label="Balanced" testId="history-balanced">
          <span className="text-lg font-semibold tabular-nums">
            {s.balancedDays} {s.balancedDays === 1 ? "day" : "days"}
          </span>
        </Stat>
      </div>
      <p className="text-xs text-muted-foreground">
        {s.locked > 0 && (
          <>
            Cash {signed(s.cashNet)}, card {signed(s.cardNet)} over {s.locked} locked {s.locked === 1 ? "day" : "days"}.{" "}
          </>
        )}
        {s.waiting > 0 &&
          `${s.waiting} ${s.waiting === 1 ? "day is" : "days are"} not locked yet, so ${s.waiting === 1 ? "it isn't" : "they aren't"} counted. `}
        {!own && s.notDeclared > 0 && `${s.notDeclared} ${s.notDeclared === 1 ? "day" : "days"} in Vista with no declaration. `}
        {s.declared === 0 && s.notDeclared === 0 && (own ? "You didn't declare cash on these days." : "Nobody declared cash on these days.")}
      </p>
    </section>
  );
}

function Stat({ label, testId, children }: { label: string; testId: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1 rounded-2xl border bg-card p-3" data-testid={testId}>
      <p className="text-xs text-muted-foreground">{label}</p>
      <div>{children}</div>
    </div>
  );
}

/** "₹30 short" / "₹30 excess" / "balanced" in a sentence. */
export function signed(diff: number): string {
  if (diff === 0) return "balanced";
  return `${formatRupees(Math.abs(diff))} ${diff < 0 ? "short" : "excess"}`;
}

/** One person's own days, newest first: declared figures, and the result once locked. Vista is shown only for locked days. */
export function OwnHistoryList({ days }: { days: readonly HistoryDay[] }) {
  if (days.length === 0) {
    return <p className="rounded-2xl border border-dashed p-5 text-center text-sm text-muted-foreground">No cash declared on these days.</p>;
  }
  return (
    <ul className="space-y-2" data-testid="history-days">
      {days.map((d) => {
        const r = lockedResult(d);
        return (
          <li key={d.businessDate} className="rounded-2xl border bg-card p-4" data-testid={`history-day-${d.businessDate}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-medium">{formatDateLong(d.businessDate)}</p>
              {r ? <OutcomeBadge diff={r.overall} /> : <CashStatusBadge status={d.status} />}
            </div>
            <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-sm tabular-nums">
              <dt className="text-muted-foreground">Cash declared</dt>
              <dd className="text-right">{formatRupees(d.cash)}</dd>
              <dt className="text-muted-foreground">Card declared</dt>
              <dd className="text-right">{formatRupees(d.card)}</dd>
              {r && d.vistaCash !== null && d.vistaCard !== null && (
                <>
                  <dt className="text-muted-foreground">Vista cash</dt>
                  <dd className="text-right">{formatRupees(d.vistaCash)}</dd>
                  <dt className="text-muted-foreground">Vista card</dt>
                  <dd className="text-right">{formatRupees(d.vistaCard)}</dd>
                  <dt className="text-muted-foreground">Cash result</dt>
                  <dd className="text-right">
                    <OutcomeBadge diff={r.cashDiff} />
                  </dd>
                  <dt className="text-muted-foreground">Card result</dt>
                  <dd className="text-right">
                    <OutcomeBadge diff={r.cardDiff} />
                  </dd>
                </>
              )}
            </dl>
            {!r && <p className="mt-2 text-xs text-muted-foreground">The result shows once this day is locked.</p>}
          </li>
        );
      })}
    </ul>
  );
}

/** Drops Vista figures of days that aren't locked, so staff never see them early. */
export function ownDays(days: readonly HistoryDay[]): HistoryDay[] {
  return days.map((d) => (d.status === "LOCKED" ? d : { ...d, vistaCash: null, vistaCard: null }));
}
