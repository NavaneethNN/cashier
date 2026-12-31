"use client";

import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { type ReactNode, Suspense, useState } from "react";
import { ArrowLeft, ReceiptText, WifiOff } from "lucide-react";
import { HISTORY_HOURS } from "@kg/qr/guest-history";
import { refundText } from "@/lib/cart-lines";
import { menuPath } from "@/lib/order-history";
import { useKeptOrders } from "@/lib/use-kept-orders";
import { usePaidReturn } from "../use-paid-return";
import { OrderCard } from "./order-card";
import { useFreshOrders } from "./use-fresh-orders";

const BUTTON = "press font-display flex h-13 items-center justify-center rounded-2xl px-6 text-[15px] font-extrabold";

/** Every order made in this browser in the last hours, newest first, each kept up to date while the page is open. */
export function OrderHistory() {
  const orders = useKeptOrders();
  const unreachable = useFreshOrders(orders);
  const [refund, setRefund] = useState<number | null>(null);
  return (
    <div data-testid="guest-history">
      <header className="sticky top-0 z-30 flex items-center gap-2 bg-background/88 px-2 py-2 backdrop-blur-xl">
        <span className="seam absolute inset-x-6 bottom-0" aria-hidden />
        <ToMenu className="flex size-11 shrink-0 items-center justify-center rounded-full" label="Back to the menu">
          <ArrowLeft className="size-5" />
        </ToMenu>
        <div className="min-w-0 flex-1">
          <h1 className="font-headline truncate text-lg">Your orders</h1>
          <p className="truncate text-[13px] text-muted-foreground">KG Cinemas · Last {HISTORY_HOURS} hours</p>
        </div>
      </header>

      <Suspense fallback={null}>
        <LatePayment onRefund={setRefund} />
      </Suspense>
      <div className="space-y-3.5 px-3.5 pt-4">
        {refund !== null && (
          <p role="alert" className="rounded-2xl bg-amber-300/10 p-4 text-sm leading-6 font-medium text-amber-200" data-testid="guest-late-refund">
            {refundText(refund)}
          </p>
        )}
        {unreachable && orders && orders.length > 0 && (
          <p role="status" className="flex items-center gap-3 rounded-2xl bg-white/6 px-4 py-3 text-sm leading-5" data-testid="guest-history-offline">
            <WifiOff className="size-5 shrink-0 text-muted-foreground" aria-hidden />
            No connection right now. This is what we last knew; it updates by itself.
          </p>
        )}
        {orders === null ? (
          <div role="status" aria-label="Loading your orders" className="shimmer h-56 rounded-3xl" />
        ) : orders.length === 0 ? (
          <Empty />
        ) : (
          <>
            <ul className="space-y-3.5">
              {orders.map((o, n) => (
                <OrderCard key={o.id} order={o} n={n} />
              ))}
            </ul>
            <ToMenu className={`${BUTTON} raised text-(--highlight)`} testId="guest-order-more">
              Order something more
            </ToMenu>
            <p className="px-4 pt-1 text-center text-[13px] leading-relaxed text-balance text-muted-foreground">
              Orders made on this phone stay here for {HISTORY_HOURS} hours. Show the order number at the counter if you are asked.
            </p>
          </>
        )}
      </div>
    </div>
  );
}

function Empty() {
  return (
    <div className="rise flex flex-col items-center px-4 pt-[16vh] text-center" data-testid="guest-history-empty">
      <span className="raised flex size-18 items-center justify-center rounded-full">
        <ReceiptText className="size-8 text-(--highlight)" strokeWidth={1.75} aria-hidden />
      </span>
      <h2 className="font-headline mt-6 text-2xl">No orders yet</h2>
      <p className="mt-2 max-w-68 text-[15px] leading-6 text-balance text-muted-foreground">
        What you order on this phone shows here for {HISTORY_HOURS} hours, so you can follow each order.
      </p>
      <ToMenu className={`${BUTTON} gold mt-7 min-w-52`} testId="guest-see-menu">
        See the menu
      </ToMenu>
    </div>
  );
}

type Way = { className: string; children: ReactNode; label?: string; testId?: string };

/** A way back to the menu this page was opened from. The address is known in the browser only, so until then it is just drawn. */
function ToMenu(props: Way) {
  return (
    <Suspense
      fallback={
        <span className={props.className} aria-hidden>
          {props.children}
        </span>
      }
    >
      <MenuLink {...props} />
    </Suspense>
  );
}
function MenuLink({ className, children, label, testId }: Way) {
  const { token } = useParams<{ token: string }>();
  const test = useSearchParams().get("test");
  return (
    <Link href={menuPath(token, test)} className={className} aria-label={label} data-testid={testId}>
      {children}
    </Link>
  );
}

/** A payment made before the page closed: its order joins the list. */
function LatePayment({ onRefund }: { onRefund: (amountPaise: number) => void }) {
  const { token } = useParams<{ token: string }>();
  usePaidReturn(token, useSearchParams().get("test"), onRefund, true);
  return null;
}
