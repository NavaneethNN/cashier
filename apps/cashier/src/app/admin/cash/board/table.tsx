import { cn } from "cn";
import { OutcomeBadge } from "@/components/cash";
import { formatRupees, parseOptionalAmount, type reconcile } from "@kg/core/cash";
import type { AdminCashRow } from "@/lib/data/cash";
import { COLS } from "./columns";
import { type Filter, FILTERS } from "./filters";
import type { VistaText } from "./vista";

/** The column headings, when the list has room for the table. */
export function TableHead() {
  return (
    <>
      <div className={cn("hidden gap-x-2 rounded-t-2xl border-b bg-muted/40 px-4 pt-2.5 text-xs font-medium text-muted-foreground @5xl:grid", COLS)}>
        <span />
        <span className="col-span-3 border-b pb-1 text-center tracking-wide uppercase">Cash</span>
        <span className="col-span-3 border-b pb-1 text-center tracking-wide uppercase">Card</span>
        <span />
        <span />
      </div>
      <div className={cn("hidden gap-x-2 border-b bg-muted/40 px-4 py-2 text-xs font-medium text-muted-foreground @5xl:grid", COLS)}>
        <span>Staff</span>
        <span className="text-right">Declared</span>
        <span>Vista</span>
        <span className="text-right">Difference</span>
        <span className="text-right">Declared</span>
        <span>Vista</span>
        <span className="text-right">Difference</span>
        <span className="text-right">Overall</span>
        <span />
      </div>
    </>
  );
}

/** The last line of the table. */
export function Totals({
  shown,
  shownResults,
  vista,
  filter,
}: {
  shown: AdminCashRow[];
  shownResults: ReturnType<typeof reconcile>[];
  vista: Record<string, VistaText>;
  filter: Filter;
}) {
  // Column totals for the rows shown (differences only where both sides are known).
  const typed = (text: string | undefined) => {
    const p = parseOptionalAmount(text ?? "");
    return p.ok ? p.value : null;
  };
  const sum = (f: (r: AdminCashRow) => number | null | undefined) => shown.reduce((t, r) => t + (f(r) ?? 0), 0);
  const foot = {
    cash: sum((r) => r.declaration?.cash),
    card: sum((r) => r.declaration?.card),
    vCash: sum((r) => typed(vista[r.userId]?.cash)),
    vCard: sum((r) => typed(vista[r.userId]?.card)),
    cashDiff: shownResults.reduce((t, x) => t + x.cashDiff, 0),
    cardDiff: shownResults.reduce((t, x) => t + x.cardDiff, 0),
    overall: shownResults.reduce((t, x) => t + x.overall, 0),
  };

  return (
    <div
      className={cn("hidden items-center gap-x-2 rounded-b-2xl border-t-2 bg-muted/40 px-4 py-3 text-sm font-semibold tabular-nums @5xl:grid", COLS)}
      data-testid="cash-totals"
    >
      <span>Total{filter !== "all" ? ` (${FILTERS.find((f) => f.id === filter)!.label.toLowerCase()})` : ""}</span>
      <span className="text-right">{formatRupees(foot.cash)}</span>
      <span className="pl-3">{formatRupees(foot.vCash)}</span>
      <span className="text-right">{shownResults.length ? <OutcomeBadge diff={foot.cashDiff} /> : "—"}</span>
      <span className="text-right">{formatRupees(foot.card)}</span>
      <span className="pl-3">{formatRupees(foot.vCard)}</span>
      <span className="text-right">{shownResults.length ? <OutcomeBadge diff={foot.cardDiff} /> : "—"}</span>
      <span className="text-right">{shownResults.length ? <OutcomeBadge diff={foot.overall} /> : "—"}</span>
      <span />
    </div>
  );
}
