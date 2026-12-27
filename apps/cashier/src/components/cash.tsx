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
} from "@kg/core/cash";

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
  change = 0,
  changeTo,
  voucher = 0,
  compare,
  className,
}: {
  counts: Record<number, number>;
  card: number;
  /** Change cash handed over (part of the cash total), and to whom. */
  change?: number;
  changeTo?: string;
  /** Vouchers that count (part of the cash total). */
  voucher?: number;
  /** Show the submitted figures next to these corrected ones, highlighting what changed. */
  compare?: { counts: Record<number, number>; card: number };
  className?: string;
}) {
  const cash = NOTES.reduce((s, d) => s + lineAmount(d, counts[d] ?? 0), 0) + (counts[COINS] ?? 0) + change + voucher;
  const before = compare
    ? NOTES.reduce((s, d) => s + lineAmount(d, compare.counts[d] ?? 0), 0) + (compare.counts[COINS] ?? 0) + change + voucher
    : 0;
  const changed = (a: number, b: number) => compare !== undefined && a !== b;
  return (
    <table className={cn("w-full text-sm tabular-nums [&_td+td]:pl-3 [&_th+th]:pl-3", className)}>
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
        {change > 0 && (
          <tr className="border-b border-dashed" data-testid="breakdown-change">
            <td className="py-1.5">
              Change cash{changeTo && <span className="text-muted-foreground"> → {changeTo}</span>}
            </td>
            {compare && <td className="py-1.5 text-right text-muted-foreground">{formatRupees(change)}</td>}
            <td className="py-1.5 text-right" />
            <td className="py-1.5 text-right">{formatRupees(change)}</td>
          </tr>
        )}
        {voucher > 0 && (
          <tr className="border-b border-dashed" data-testid="breakdown-voucher">
            <td className="py-1.5">Vouchers</td>
            {compare && <td className="py-1.5 text-right text-muted-foreground">{formatRupees(voucher)}</td>}
            <td className="py-1.5 text-right" />
            <td className="py-1.5 text-right">{formatRupees(voucher)}</td>
          </tr>
        )}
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
  const rows = [
    { label: "Cash", mine: cash, vista: vistaCash, diff: r.cashDiff, total: false },
    { label: "Card", mine: card, vista: vistaCard, diff: r.cardDiff, total: false },
    { label: "Overall", mine: cash + card, vista: vistaCash + vistaCard, diff: r.overall, total: true },
  ];
  // Sized by its own width, not the screen's: a phone card or a narrow admin panel gets one
  // block per line (label and result, then Declared and Vista); wider spaces get the table.
  return (
    <div className={cn("@container space-y-2", className)} data-testid={testId}>
      <div role="table" aria-label="Declared and Vista figures" className="text-sm tabular-nums @[26rem]:grid @[26rem]:grid-cols-[auto_minmax(0,1fr)_minmax(0,1fr)_auto] @[26rem]:gap-x-4">
        <div role="row" className="hidden border-b text-xs text-muted-foreground @[26rem]:col-span-4 @[26rem]:grid @[26rem]:grid-cols-subgrid">
          <span role="columnheader" className="py-1.5 font-medium">
            <span className="sr-only">Figure</span>
          </span>
          <span role="columnheader" className="py-1.5 text-right font-medium">
            Declared
          </span>
          <span role="columnheader" className="py-1.5 text-right font-medium">
            Vista
          </span>
          <span role="columnheader" className="py-1.5 text-right font-medium">
            Result
          </span>
        </div>
        {rows.map(({ label, mine, vista, diff, total }) => (
          <div
            key={label}
            role="row"
            className={cn(
              "grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 py-2 @[26rem]:col-span-4 @[26rem]:grid-cols-subgrid @[26rem]:gap-y-0 @[26rem]:py-1.5",
              total ? "font-semibold" : "border-b border-dashed",
            )}
          >
            <span role="rowheader" className={cn("order-1 min-w-0 @[26rem]:order-none", !total && "font-medium")}>
              {label}
            </span>
            <span role="cell" className="order-3 min-w-0 @[26rem]:order-none @[26rem]:text-right">
              <span className="block text-xs font-normal text-muted-foreground @[26rem]:hidden">Declared</span>
              {formatRupees(mine)}
            </span>
            <span role="cell" className="order-4 min-w-0 text-right @[26rem]:order-none">
              <span className="block text-xs font-normal text-muted-foreground @[26rem]:hidden">Vista</span>
              {formatRupees(vista)}
            </span>
            <span role="cell" className="order-2 min-w-0 justify-self-end @[26rem]:order-none">
              <OutcomeBadge diff={diff} />
            </span>
          </div>
        ))}
      </div>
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
