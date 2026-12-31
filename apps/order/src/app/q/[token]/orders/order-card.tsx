import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { cn } from "cn";
import { formatRupeesShort } from "@kg/core/cash";
import { formatTime } from "@kg/core/dates";
import { stillOpen } from "@kg/qr/guest-history";
import { StepBar } from "@/components/step-bar";
import { type KeptOrder, trackerPath } from "@/lib/order-history";
import { orderSteps } from "@/lib/order-steps";

/** Items named on a card; the rest are counted. */
const SHOWN = 4;

/** One order in the guest's history: its number, how far it is, what was in it and what was paid. Opens the order's own page. */
export function OrderCard({ order, n }: { order: KeptOrder; n: number }) {
  const { card } = order;
  return (
    <li className="rise" style={{ "--i": Math.min(n, 5) } as React.CSSProperties}>
      <Link
        href={trackerPath(order)}
        className={cn("press block rounded-3xl bg-card px-4 py-4 ring-1", card && stillOpen(card) ? "ring-primary/30" : "ring-white/6")}
        data-testid={`guest-history-${order.number}`}
      >
        <div className="flex items-center gap-3.5">
          <span className="kg-frame flex h-15 min-w-15 shrink-0 flex-col items-center justify-center rounded-2xl px-2">
            <span className="text-[10px] leading-none font-bold tracking-widest text-muted-foreground uppercase">Order</span>
            <span className="font-headline gold-text mt-1 text-[1.625rem] leading-none tabular-nums">{order.number}</span>
          </span>
          {card ? <Standing card={card} /> : <Waiting />}
          <ChevronRight className="size-5 shrink-0 text-muted-foreground" aria-hidden />
        </div>
        {card && <Details card={card} />}
      </Link>
    </li>
  );
}

type Card = NonNullable<KeptOrder["card"]>;

/** Where the order is, in words, then where it goes and when it was placed. */
function Standing({ card }: { card: Card }) {
  const { steps, at } = orderSteps(card.status, card.delivery === "collect");
  const cancelled = card.status === "cancelled";
  const done = card.status === "served";
  return (
    <span className="min-w-0 flex-1">
      <span
        className={cn("font-display block text-base leading-snug font-extrabold", cancelled ? "text-destructive" : !done && "text-(--highlight)")}
        data-testid="guest-history-status"
      >
        {cancelled ? "Order cancelled" : steps[Math.max(0, at)]!.label}
      </span>
      <span className="mt-0.5 block text-[13px] leading-snug text-muted-foreground">{card.where}</span>
      <span className="block text-[13px] leading-snug text-muted-foreground">
        {formatTime(new Date(card.placedAt))}
        {card.when && ` · ${card.when}`}
      </span>
    </span>
  );
}

/** Just placed, and the server hasn't been reached since. */
function Waiting() {
  return (
    <span className="min-w-0 flex-1 space-y-2" role="status" aria-label="Loading this order">
      <span className="shimmer block h-4 w-36 max-w-full rounded-full" />
      <span className="shimmer block h-3 w-28 max-w-full rounded-full" />
    </span>
  );
}

function Details({ card }: { card: Card }) {
  const { steps, at } = orderSteps(card.status, card.delivery === "collect");
  const more = card.items.length - SHOWN;
  // One left over is named too: the line it takes is the same.
  const items = more > 1 ? card.items.slice(0, SHOWN) : card.items;
  return (
    <>
      {card.status !== "served" && card.status !== "cancelled" && <StepBar steps={steps.length} at={at} className="mt-4" />}
      {card.refund && (
        <span className="mt-4 block rounded-2xl bg-amber-300/10 px-3.5 py-3 text-sm leading-5 font-medium text-amber-200" data-testid="guest-history-refund">
          {card.refund.given
            ? `${formatRupeesShort(card.refund.paise)} was given back to you in cash.`
            : `Please collect ${formatRupeesShort(card.refund.paise)} back in cash at the counter. Show this page.`}
        </span>
      )}
      <span className="dashed mt-4 block space-y-1 border-t pt-3.5 text-sm">
        {items.map((i, n) => (
          <span key={n} className="flex gap-2">
            <span className="w-6 shrink-0 text-muted-foreground tabular-nums">{i.quantity}×</span>
            <span className="min-w-0 flex-1">{i.name}</span>
          </span>
        ))}
        {more > 1 && <span className="block pl-8 text-muted-foreground">and {more} more items</span>}
      </span>
      <span className="dashed font-display mt-3.5 flex justify-between border-t pt-3 text-[15px] font-extrabold">
        <span>Paid</span>
        <span className="tabular-nums">{formatRupeesShort(card.paidPaise)}</span>
      </span>
    </>
  );
}
