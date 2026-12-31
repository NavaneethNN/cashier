"use client";

import Link from "next/link";
import { useEffect } from "react";
import { ReceiptText, UtensilsCrossed } from "lucide-react";
import { type GuestOrderCard, HISTORY_HOURS } from "@kg/qr/guest-history";
import { historyPath, keepCard, menuPath } from "@/lib/order-history";
import { useKeptOrders } from "@/lib/use-kept-orders";

const PILL = "raised press inline-flex h-11 items-center justify-center gap-2 rounded-full px-4 text-sm font-bold text-(--highlight)";

/** The way to the guest's order history from the menu's header, with how many orders are in it. */
export function OrdersButton({ token, test }: { token: string; test: string | null }) {
  const count = useKeptOrders()?.length ?? 0;
  return (
    <Link
      href={historyPath(token, test)}
      className="press relative flex size-11 shrink-0 flex-col items-center justify-center gap-0.5 text-foreground/80"
      aria-label={count > 0 ? `Your orders: ${count} in the last ${HISTORY_HOURS} hours` : "Your orders"}
      data-testid="guest-orders"
    >
      <ReceiptText className="size-5 text-(--highlight)" aria-hidden />
      <span className="text-[10px] leading-tight font-extrabold tracking-wide">ORDERS</span>
      {count > 0 && (
        <span
          className="gold absolute -top-0.5 right-0 flex h-4.5 min-w-4.5 items-center justify-center rounded-full px-1 text-[11px] leading-none font-extrabold tabular-nums ring-2 ring-background"
          data-testid="guest-orders-count"
        >
          {count}
        </span>
      )}
    </Link>
  );
}

/** Where the menu is closed or paused: a guest who ordered before that still gets to their orders. */
export function OrdersWhenClosed({ token, test }: { token: string; test: string | null }) {
  const kept = useKeptOrders();
  if (!kept?.length) return null;
  return (
    <Link href={historyPath(token, test)} className={PILL} data-testid="guest-orders">
      <ReceiptText className="size-4.5" aria-hidden /> Your orders
    </Link>
  );
}

/** On an order's page, when it was made in this browser: the way to all of the guest's orders. Keeps how it is now for them. */
export function AllOrders({ card }: { card: GuestOrderCard }) {
  const order = useKeptOrders()?.find((o) => o.id === card.id);
  const missing = order?.card === null;
  useEffect(() => {
    if (missing) keepCard(card);
  }, [missing, card]);
  if (!order) return null;
  return (
    <Link href={historyPath(order.token, order.test)} className={PILL} data-testid="guest-all-orders">
      <ReceiptText className="size-4.5" aria-hidden /> All orders
    </Link>
  );
}

/** On an order's page, when it was made in this browser: back to the menu it came from. */
export function OrderMore({ id }: { id: string }) {
  const order = useKeptOrders()?.find((o) => o.id === id);
  if (!order) return null;
  return (
    <Link href={menuPath(order.token, order.test)} className={PILL} data-testid="guest-order-more">
      <UtensilsCrossed className="size-4.5" aria-hidden /> Order something more
    </Link>
  );
}
