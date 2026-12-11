import { CheckCircle2, Clock, Lock, Send } from "lucide-react";
import { cn } from "cn";
import {
  CASH_STATUS_LABEL,
  type CashStatus,
  COINS,
  formatRupees,
  lineAmount,
  NOTES,
  noteLabel,
  type Outcome,
  outcome,
  reconcile,
} from "@/lib/cash";

const OUTCOME_STYLE: Record<Outcome, string> = {
  short: "border-destructive/30 bg-destructive/10 text-destructive",
  excess: "border-warning/30 bg-warning/10 text-warning",
  balanced: "border-success/30 bg-success/10 text-success",
};

/** "₹30 short" / "₹30 excess" / "Balanced" pill for one difference (declared − Vista). */
export function OutcomeBadge({ diff, className }: { diff: number; className?: string }) {
  const o = outcome(diff);
  return (
    <span
      className={cn(
        "inline-flex h-6 items-center rounded-full border px-2 text-xs font-medium whitespace-nowrap tabular-nums",
        OUTCOME_STYLE[o],
        className,
      )}
    >
      {o === "balanced" ? "Balanced" : `${formatRupees(Math.abs(diff))} ${o}`}
    </span>
  );
}

const STATUS_STYLE: Record<CashStatus | "NONE", string> = {
  NONE: "border-border bg-muted text-muted-foreground",
  SUBMITTED: "border-primary/30 bg-primary/10 text-primary",
  EDIT_PENDING: "border-warning/30 bg-warning/10 text-warning",
  LOCK_PENDING: "border-warning/30 bg-warning/10 text-warning",
  LOCKED: "border-success/30 bg-success/10 text-success",
};
const STATUS_ICON = { NONE: Clock, SUBMITTED: CheckCircle2, EDIT_PENDING: Send, LOCK_PENDING: Send, LOCKED: Lock };

export function CashStatusBadge({ status, className }: { status: CashStatus | null; className?: string }) {
  const key = status ?? "NONE";
  const Icon = STATUS_ICON[key];
  return (
    <span
      className={cn(
        "inline-flex h-6 items-center gap-1 rounded-full border px-2.5 text-xs font-medium whitespace-nowrap",
        STATUS_STYLE[key],
        className,
      )}
    >
      <Icon className="size-3.5" aria-hidden />
      {status ? CASH_STATUS_LABEL[status] : "Not submitted"}
    </span>
  );
}

/** Read-only note breakdown: ₹500 × 3 = ₹1,500 … coins, cash total, card. */
export function Breakdown({
  counts,
  card,
  compare,
  className,
}: {
  counts: Record<number, number>;
  card: number;
  /** Show the submitted figures next to these corrected ones, highlighting what changed. */
  compare?: { counts: Record<number, number>; card: number };
  className?: string;
}) {
  const cash = NOTES.reduce((s, d) => s + lineAmount(d, counts[d] ?? 0), 0) + (counts[COINS] ?? 0);
  const before = compare ? NOTES.reduce((s, d) => s + lineAmount(d, compare.counts[d] ?? 0), 0) + (compare.counts[COINS] ?? 0) : 0;
  const changed = (a: number, b: number) => compare !== undefined && a !== b;
  return (
    <table className={cn("w-full text-sm tabular-nums", className)}>
      <thead className="text-xs text-muted-foreground">
        <tr className="border-b">
          <th className="py-1.5 text-left font-medium">Note</th>
          {compare && <th className="py-1.5 text-right font-medium">You submitted</th>}
          <th className="py-1.5 text-right font-medium">{compare ? "Corrected" : "Count"}</th>
          <th className="py-1.5 text-right font-medium">Amount</th>
        </tr>
      </thead>
      <tbody>
        {NOTES.map((d) => {
          const n = counts[d] ?? 0;
          const was = compare?.counts[d] ?? 0;
          const diff = changed(n, was);
          return (
            <tr key={d} className={cn("border-b border-dashed", diff && "bg-warning/10 font-semibold")}>
              <td className="py-1.5">{noteLabel(d)}</td>
              {compare && <td className="py-1.5 text-right text-muted-foreground">× {was}</td>}
              <td className="py-1.5 text-right">× {n}</td>
              <td className="py-1.5 text-right">{formatRupees(lineAmount(d, n))}</td>
            </tr>
          );
        })}
        <tr className={cn("border-b border-dashed", changed(counts[COINS] ?? 0, compare?.counts[COINS] ?? 0) && "bg-warning/10 font-semibold")}>
          <td className="py-1.5">Coins</td>
          {compare && <td className="py-1.5 text-right text-muted-foreground">{formatRupees(compare.counts[COINS] ?? 0)}</td>}
          <td className="py-1.5 text-right" />
          <td className="py-1.5 text-right">{formatRupees(counts[COINS] ?? 0)}</td>
        </tr>
        <tr className="border-b font-semibold">
          <td className="py-1.5">Cash total</td>
          {compare && <td className="py-1.5 text-right text-muted-foreground">{formatRupees(before)}</td>}
          <td />
          <td className="py-1.5 text-right">{formatRupees(cash)}</td>
        </tr>
        <tr className={cn("font-semibold", changed(card, compare?.card ?? 0) && "bg-warning/10")}>
          <td className="py-1.5">Card</td>
          {compare && <td className="py-1.5 text-right text-muted-foreground">{formatRupees(compare.card)}</td>}
          <td />
          <td className="py-1.5 text-right">{formatRupees(card)}</td>
        </tr>
      </tbody>
    </table>
  );
}

/** Declared vs Vista for cash and card, the differences and the summary sentence. */
export function ResultTable({
  cash,
  card,
  vistaCash,
  vistaCard,
  className,
  testId,
}: {
  cash: number;
  card: number;
  vistaCash: number;
  vistaCard: number;
  className?: string;
  testId?: string;
}) {
  const r = reconcile({ cash, card }, { cash: vistaCash, card: vistaCard });
  return (
    <div className={cn("space-y-2", className)} data-testid={testId}>
      <table className="w-full text-sm tabular-nums">
        <thead className="text-xs text-muted-foreground">
          <tr className="border-b">
            <th className="py-1.5 text-left font-medium" />
            <th className="py-1.5 text-right font-medium">Declared</th>
            <th className="py-1.5 text-right font-medium">Vista</th>
            <th className="py-1.5 text-right font-medium">Result</th>
          </tr>
        </thead>
        <tbody>
          {(
            [
              ["Cash", cash, vistaCash, r.cashDiff],
              ["Card", card, vistaCard, r.cardDiff],
            ] as const
          ).map(([label, mine, vista, diff]) => (
            <tr key={label} className="border-b border-dashed">
              <td className="py-1.5 font-medium">{label}</td>
              <td className="py-1.5 text-right">{formatRupees(mine)}</td>
              <td className="py-1.5 text-right">{formatRupees(vista)}</td>
              <td className="py-1.5 text-right">
                <OutcomeBadge diff={diff} />
              </td>
            </tr>
          ))}
          <tr className="font-semibold">
            <td className="py-1.5">Overall</td>
            <td className="py-1.5 text-right">{formatRupees(cash + card)}</td>
            <td className="py-1.5 text-right">{formatRupees(vistaCash + vistaCard)}</td>
            <td className="py-1.5 text-right">
              <OutcomeBadge diff={r.overall} />
            </td>
          </tr>
        </tbody>
      </table>
      <p
        className={cn(
          "rounded-lg border px-3 py-2 text-sm font-medium",
          OUTCOME_STYLE[r.overallOutcome === "balanced" && (r.cash !== "balanced" || r.card !== "balanced") ? "excess" : r.overallOutcome],
        )}
        data-testid={testId ? `${testId}-summary` : undefined}
      >
        {r.summary}
      </p>
    </div>
  );
}
