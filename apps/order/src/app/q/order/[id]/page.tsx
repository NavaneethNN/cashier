import type { Metadata } from "next";
import { type CSSProperties, Suspense } from "react";
import { CheckCircle2, ChefHat, Clock, HandPlatter, XCircle } from "lucide-react";
import { cn } from "cn";
import { Brand } from "@/components/brand";
import { OrderLive } from "@/components/order-live";
import { Skeleton } from "@kg/ui/skeleton";
import { formatRupeesShort } from "@kg/core/cash";
import { orderPlace } from "@kg/qr/order-place";
import { getGuestOrder, qrGuestVersion, sectionNames } from "@kg/qr/orders";

export const metadata: Metadata = { title: "Your order" };

export default function TrackerPage({ params, searchParams }: PageProps<"/q/order/[id]">) {
  return (
    <Suspense fallback={<Skeleton className="mx-auto mt-24 size-64 rounded-full" />}>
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
    return <p className="mt-[30vh] text-center leading-7 text-balance text-foreground/80">We couldn&apos;t find this order. Please ask at the counter.</p>;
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
    <div className="mx-auto w-full max-w-lg space-y-8" data-testid="guest-tracker">
      {waiting && version && <OrderLive id={id} orderKey={key} version={version} />}
      <header className="text-center">
        <Brand className="rise pt-2" />
        <div className="pt-12 pb-8">
          <p className="rise text-[15px] text-foreground/80 [--i:1]">Order number</p>
          <p className="font-headline gold-text rise mt-2 text-8xl leading-none tabular-nums [--i:2]" data-testid="guest-order-number">
            {order.number}
          </p>
        </div>
        <p className="font-display rise text-lg font-semibold [--i:3]">{place.where}</p>
        {place.when && <p className="rise mt-0.5 text-muted-foreground [--i:3]">{place.when}</p>}
      </header>

      {order.status === "cancelled" ? (
        <div className="flex items-start gap-3 rounded-3xl bg-destructive/12 p-5">
          <XCircle className="size-5 shrink-0 text-destructive" />
          <p className="leading-6">This order was cancelled. If you have a question, please ask at the counter.</p>
        </div>
      ) : (
        <ol data-testid="guest-status">
          {steps.map((s, i) => (
            <li
              key={s.key}
              aria-current={i === rank ? "step" : undefined}
              className={cn("rise relative flex items-center gap-4 pb-6 last:pb-0", i > rank && "text-muted-foreground")}
              style={{ "--i": i + 4 } as CSSProperties}
            >
              {/* The line down to the next step: lit once this one is done. */}
              {i < steps.length - 1 && (
                <span className={cn("absolute top-12 bottom-0 left-6 w-px", i < rank ? "bg-(--highlight)/60" : "bg-white/12")} aria-hidden />
              )}
              <span
                className={cn(
                  "flex size-12 shrink-0 items-center justify-center rounded-full",
                  i === rank
                    ? "bg-primary text-primary-foreground shadow-[0_0_2rem_-0.25rem_var(--primary)]"
                    : i < rank
                      ? "bg-primary/25 text-(--highlight)"
                      : "bg-white/6",
                )}
              >
                <s.icon className="size-5" aria-hidden />
              </span>
              <span className={cn("font-display text-lg", i === rank ? "font-semibold" : "font-medium")}>{s.label}</span>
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

      <section className="rounded-3xl bg-white/5 p-5">
        {names && order.status !== "cancelled" && (
          <p className="mb-2 text-sm text-muted-foreground">{collect ? "Collect each part at its own counter." : "Your order comes in separate deliveries."}</p>
        )}
        {(names ? order.parts : [null]).map((p) => (
          <div key={p?.partNo ?? 0} className="mb-2" data-testid={p ? `guest-part-${p.partNo}` : undefined}>
            {p && (
              <p className="flex justify-between gap-2 pb-1 font-medium">
                <span>{(p.sectionId && names?.[p.sectionId]) || "Counter"}</span>
                <span className="text-(--highlight)">{partLabel(p.status, collect)}</span>
              </p>
            )}
            <ul className="space-y-2">
              {order.items
                .filter((i) => !p || i.partNo === p.partNo)
                .map((i) => (
                  <li key={i.id} className="flex gap-2">
                    <span className="w-7 text-muted-foreground tabular-nums">{i.quantity}×</span>
                    <span className="flex-1">{i.name}</span>
                    <span className="tabular-nums">{formatRupeesShort(i.pricePaise * i.quantity)}</span>
                  </li>
                ))}
            </ul>
          </div>
        ))}
        <p className="font-display mt-4 flex justify-between border-t border-white/10 pt-4 text-lg font-semibold">
          <span>{order.paid ? "Paid" : "Total"}</span>
          <span className="tabular-nums">{formatRupeesShort(order.subtotalPaise)}</span>
        </p>
      </section>
      {!finished && (
        <p className="text-center text-sm leading-6 text-balance text-muted-foreground">
          This page updates by itself. Keep it open, or show the order number at the counter.
        </p>
      )}
    </div>
  );
}
