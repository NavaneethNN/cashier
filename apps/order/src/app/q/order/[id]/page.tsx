import type { Metadata } from "next";
import { Suspense } from "react";
import { Check, CheckCircle2, ChefHat, Clock, HandPlatter, XCircle } from "lucide-react";
import { cn } from "cn";
import { Brand } from "@/components/brand";
import { OrderLive } from "@/components/order-live";
import { formatRupeesShort } from "@kg/core/cash";
import { orderPlace } from "@kg/qr/order-place";
import { getGuestOrder, qrGuestVersion, sectionNames } from "@kg/qr/orders";

export const metadata: Metadata = { title: "Your order" };

export default function TrackerPage({ params, searchParams }: PageProps<"/q/order/[id]">) {
  return (
    <Suspense fallback={<div className="shimmer mx-3.5 mt-14 h-72 rounded-3xl" role="status" aria-label="Loading your order" />}>
      <Tracker params={params} searchParams={searchParams} />
    </Suspense>
  );
}

/**
 * Received → being prepared → delivered; an order to collect is also called when it is ready.
 * The guest keeps this page open during the film: dark like the menu, and nothing on it keeps moving. Later, "Order again for the
 * interval" (idea 12) goes under the order, as a second order with its own UPI payment.
 */
const stepsFor = (collect: boolean) => [
  { key: "placed", label: "Order received", icon: Clock },
  { key: "preparing", label: "Being prepared", icon: ChefHat },
  ...(collect ? [{ key: "ready", label: "Ready: please collect it", icon: CheckCircle2 }] : []),
  { key: "served", label: collect ? "Collected" : "Delivered to your seat", icon: HandPlatter },
];
/** For a seat, a finished part waiting to be brought is still "being prepared". */
const stepKey = (status: string, collect: boolean) => (status === "accepted" || (status === "ready" && !collect) ? "preparing" : status);
const partLabel = (status: string, collect: boolean) =>
  ({ placed: "Received", preparing: "Being prepared", ready: "Ready to collect", served: collect ? "Collected" : "Delivered", cancelled: "Cancelled" })[
    stepKey(status, collect)
  ];

async function Tracker({ params, searchParams }: Pick<PageProps<"/q/order/[id]">, "params" | "searchParams">) {
  const { id } = await params;
  const k = (await searchParams).k;
  const key = typeof k === "string" ? k : "";
  const version = await qrGuestVersion(id, key);
  const order = version === null ? null : await getGuestOrder(id, key);
  if (!order) {
    return <p className="mt-[30vh] px-6 text-center leading-7 text-balance text-foreground/80">We couldn&apos;t find this order. Please ask at the counter.</p>;
  }
  const place = orderPlace(order);
  // Several deliveries (or counters to collect from): show where each part stands.
  const names = order.workflow === "separate" && order.parts.length > 1 ? await sectionNames() : null;
  const collect = order.delivery === "collect";
  const steps = stepsFor(collect);
  const rank = steps.findIndex((s) => s.key === stepKey(order.status, collect));
  const finished = order.status === "served" || order.status === "cancelled";
  // Also kept up to date until the guest has their money back.
  const waiting = !finished || order.refund?.given === false;
  const current = steps[Math.max(0, rank)];
  return (
    <div className="mx-auto w-full max-w-lg space-y-3.5 px-3.5 pt-3" data-testid="guest-tracker">
      {waiting && version && <OrderLive id={id} orderKey={key} version={version} />}
      <Brand className="rise justify-start px-1.5 pb-1" />

      <section className="guest-light rise relative overflow-hidden rounded-3xl bg-card px-5 pt-5 pb-6 ring-1 ring-white/6 [--i:1]">
        <span className="seam absolute inset-x-8 top-0" aria-hidden />
        {order.status === "cancelled" ? (
          <div className="flex items-start gap-3">
            <XCircle className="size-6 shrink-0 text-destructive" />
            <div>
              <h1 className="font-headline text-2xl">Order cancelled</h1>
              <p className="mt-1 leading-6 text-muted-foreground">If you have a question, please ask at the counter.</p>
            </div>
          </div>
        ) : (
          <>
            <p className="caps text-(--kg-red-text)!">{finished ? "All done" : "Order status"}</p>
            <h1 className="font-headline mt-1.5 text-[1.75rem]" data-testid="guest-status-now">
              {current?.label}
            </h1>
            <p className="mt-1 text-[15px] text-muted-foreground">
              {place.where}
              {place.when && ` · ${place.when}`}
            </p>
            {/* One part of the bar for each step: lit up to where the order is. Nothing in it moves during the film. */}
            <div className="mt-5 flex gap-1.5" aria-hidden>
              {steps.map((s, i) => (
                <span key={s.key} className={cn("h-1.5 flex-1 rounded-full", i <= rank ? "gold" : "bg-white/10")} />
              ))}
            </div>
          </>
        )}
        <div className="kg-frame mt-6 flex items-end justify-between gap-4 rounded-2xl px-4 py-3.5">
          <div>
            <p className="caps">Order number</p>
            <p className="font-headline gold-text mt-1 text-6xl leading-none tabular-nums" data-testid="guest-order-number">
              {order.number}
            </p>
          </div>
          <p className="max-w-36 text-right text-[13px] leading-snug text-muted-foreground">Show this number at the counter if you are asked.</p>
        </div>
      </section>

      {order.status !== "cancelled" && (
        <ol className="rise rounded-3xl bg-card px-5 py-5 [--i:2]" data-testid="guest-status">
          {steps.map((s, i) => (
            <li
              key={s.key}
              aria-current={i === rank ? "step" : undefined}
              className={cn("relative flex items-center gap-4 pb-5 last:pb-0", i > rank && "text-muted-foreground")}
            >
              {/* The line down to the next step: lit once this one is done. */}
              {i < steps.length - 1 && (
                <span className={cn("absolute top-10 bottom-0 left-5 w-0.5", i < rank ? "bg-(--highlight)/60" : "bg-white/10")} aria-hidden />
              )}
              <span
                className={cn(
                  "flex size-10 shrink-0 items-center justify-center rounded-full",
                  i === rank ? "gold shadow-[0_0_1.5rem_-0.25rem_var(--primary)]" : i < rank ? "bg-primary/22 text-(--highlight)" : "bg-white/6",
                )}
              >
                {i < rank ? <Check className="size-5" strokeWidth={3} aria-hidden /> : <s.icon className="size-5" aria-hidden />}
              </span>
              <span className={cn("font-display text-base", i === rank ? "font-extrabold" : "font-semibold")}>{s.label}</span>
            </li>
          ))}
        </ol>
      )}

      {order.refund && (
        <p className="rounded-3xl bg-amber-300/10 p-5 leading-6 font-medium text-amber-200" data-testid="guest-refund">
          {order.refund.given
            ? `${formatRupeesShort(order.refund.paise)} was given back to you in cash.`
            : `Please collect ${formatRupeesShort(order.refund.paise)} back in cash at the counter${order.status === "cancelled" ? "" : " for the items that were cancelled"}. Show this page.`}
        </p>
      )}

      <section className="rise rounded-3xl bg-card px-5 py-5 [--i:3]">
        <h2 className="font-display font-extrabold">Order summary</h2>
        {names && order.status !== "cancelled" && (
          <p className="mt-1 text-sm text-muted-foreground">{collect ? "Collect each part at its own counter." : "Your order comes in separate deliveries."}</p>
        )}
        {(names ? order.parts : [null]).map((p) => (
          <div key={p?.partNo ?? 0} className="mt-3" data-testid={p ? `guest-part-${p.partNo}` : undefined}>
            {p && (
              <p className="flex justify-between gap-2 pb-1.5 text-sm font-bold">
                <span>{(p.sectionId && names?.[p.sectionId]) || "Counter"}</span>
                <span className="text-(--highlight)">{partLabel(p.status, collect)}</span>
              </p>
            )}
            <ul className="space-y-2">
              {order.items
                .filter((i) => !p || i.partNo === p.partNo)
                .map((i) => (
                  <li key={i.id} className="flex gap-2 text-[15px]">
                    <span className="w-7 text-muted-foreground tabular-nums">{i.quantity}×</span>
                    <span className="flex-1">{i.name}</span>
                    <span className="tabular-nums">{formatRupeesShort(i.pricePaise * i.quantity)}</span>
                  </li>
                ))}
            </ul>
          </div>
        ))}
        {order.discountPaise > 0 && (
          <p className="dashed mt-4 flex justify-between border-t pt-4 text-[15px] text-(--highlight)" data-testid="guest-order-discount">
            <span>Spend target reward</span>
            <span className="tabular-nums">−{formatRupeesShort(order.discountPaise)}</span>
          </p>
        )}
        <p className={`dashed font-display flex justify-between pt-4 text-lg font-extrabold ${order.discountPaise > 0 ? "mt-2" : "mt-4 border-t"}`}>
          <span>{order.paid ? "Paid" : "Total"}</span>
          <span className="tabular-nums">{formatRupeesShort(order.subtotalPaise - order.discountPaise)}</span>
        </p>
      </section>
      {!finished && (
        <p className="px-4 pt-1 text-center text-sm leading-6 text-balance text-muted-foreground">
          This page updates by itself. You can keep it open, or show the order number at the counter.
        </p>
      )}
    </div>
  );
}
