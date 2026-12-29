import type { Metadata } from "next";
import { Suspense } from "react";
import { CheckCircle2, ChefHat, Clock, HandPlatter, XCircle } from "lucide-react";
import { cn } from "cn";
import { OrderLive } from "@/components/order-live";
import { Skeleton } from "@kg/ui/skeleton";
import { formatRupees } from "@kg/core/cash";
import { orderPlace } from "@kg/qr/order-place";
import { getGuestOrder, qrGuestVersion, sectionNames } from "@kg/qr/orders";

export const metadata: Metadata = { title: "Your order" };

export default function TrackerPage({ params, searchParams }: PageProps<"/q/order/[id]">) {
  return (
    <Suspense fallback={<Skeleton className="h-80 rounded-2xl" />}>
      <Tracker params={params} searchParams={searchParams} />
    </Suspense>
  );
}

/**
 * Received → being prepared → delivered; an order to collect is also called when it is ready.
 * Dark like the menu: the guest keeps this page open during the film. Later, "Order again for the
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
    return <p className="mt-10 text-center text-muted-foreground">We couldn&apos;t find this order. Please ask at the counter.</p>;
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
  return (
    <div className="space-y-5" data-testid="guest-tracker">
      {waiting && version && <OrderLive id={id} orderKey={key} version={version} />}
      <header className="text-center">
        <p className="text-xs font-medium tracking-[0.2em] text-primary/80 uppercase">KG Cinemas · {order.screenName}</p>
        <p className="mt-2 mb-1 text-sm text-muted-foreground">Order number</p>
        <p className="font-display text-7xl leading-none font-bold text-primary tabular-nums" data-testid="guest-order-number">
          {order.number}
        </p>
        <p className="mt-1 text-sm text-foreground/90">
          {place.where}
          {place.when ? ` · ${place.when}` : ""}
        </p>
      </header>

      {order.status === "cancelled" ? (
        <div className="flex items-start gap-3 rounded-2xl border border-destructive/40 bg-destructive/10 p-4">
          <XCircle className="size-5 shrink-0 text-destructive" />
          <p className="text-sm">This order was cancelled. If you have a question, please ask at the counter.</p>
        </div>
      ) : (
        <ol className="grid gap-2" data-testid="guest-status">
          {steps.map((s, i) => (
            <li
              key={s.key}
              className={cn(
                "flex min-h-12 items-center gap-3 rounded-xl border p-3",
                i === rank ? "border-primary/60 bg-primary/10" : i < rank ? "border-border bg-card" : "border-border/60 text-muted-foreground",
              )}
            >
              <s.icon className={cn("size-5", i <= rank ? "text-primary" : "opacity-60")} />
              <span className={cn("text-base", i === rank && "font-display font-semibold")}>{s.label}</span>
            </li>
          ))}
        </ol>
      )}

      {order.refund && (
        <p className="rounded-2xl border border-amber-400/30 bg-amber-400/10 p-4 text-sm font-medium text-amber-200" data-testid="guest-refund">
          {order.refund.given
            ? `${formatRupees(order.refund.paise)} was given back to you in cash.`
            : `Please collect ${formatRupees(order.refund.paise)} back in cash at the counter${order.status === "cancelled" ? "" : " for the items that were cancelled"}. Show this page.`}
        </p>
      )}

      <section className="rounded-2xl border border-border/70 bg-card p-4">
        {names && order.status !== "cancelled" && (
          <p className="mb-2 text-sm text-muted-foreground">{collect ? "Collect each part at its own counter." : "Your order comes in separate deliveries."}</p>
        )}
        {(names ? order.parts : [null]).map((p) => (
          <div key={p?.partNo ?? 0} className="mb-2" data-testid={p ? `guest-part-${p.partNo}` : undefined}>
            {p && (
              <p className="flex justify-between gap-2 text-sm font-medium">
                <span>{(p.sectionId && names?.[p.sectionId]) || "Counter"}</span>
                <span className="text-primary">{partLabel(p.status, collect)}</span>
              </p>
            )}
            <ul className="space-y-1 text-sm">
              {order.items
                .filter((i) => !p || i.partNo === p.partNo)
                .map((i) => (
                  <li key={i.id} className="flex gap-2">
                    <span className="w-8 text-right tabular-nums">{i.quantity}×</span>
                    <span className="flex-1">{i.name}</span>
                    <span className="tabular-nums">{formatRupees(i.pricePaise * i.quantity)}</span>
                  </li>
                ))}
            </ul>
          </div>
        ))}
        <p className="mt-2 flex justify-between border-t border-border/70 pt-2 font-semibold">
          <span>{order.paid ? "Paid" : "Total"}</span>
          <span className="tabular-nums">{formatRupees(order.subtotalPaise)}</span>
        </p>
      </section>
      {!finished && (
        <p className="text-center text-xs text-muted-foreground">This page updates by itself. Keep it open, or show the order number at the counter.</p>
      )}
    </div>
  );
}
