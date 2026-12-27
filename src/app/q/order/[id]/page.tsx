import type { Metadata } from "next";
import { Suspense } from "react";
import { CheckCircle2, ChefHat, Clock, HandPlatter, XCircle } from "lucide-react";
import { cn } from "cn";
import { QrLive } from "@/components/qr/qr-live";
import { Skeleton } from "@/components/ui/skeleton";
import { formatRupees } from "@/lib/cash";
import { orderPlace } from "@/lib/qr/order-place";
import { getGuestOrder, qrGuestVersion } from "@/lib/qr/orders";

export const metadata: Metadata = { title: "Your order" };

export default function TrackerPage({ params, searchParams }: PageProps<"/q/order/[id]">) {
  return (
    <Suspense fallback={<Skeleton className="h-80 rounded-2xl" />}>
      <Tracker params={params} searchParams={searchParams} />
    </Suspense>
  );
}

const STEPS = [
  { key: "placed", label: "Order received", icon: Clock },
  { key: "preparing", label: "Being prepared", icon: ChefHat },
  { key: "ready", label: "Ready", icon: CheckCircle2 },
  { key: "served", label: "With you", icon: HandPlatter },
] as const;
const RANK: Record<string, number> = { placed: 0, accepted: 0, preparing: 1, ready: 2, served: 3 };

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
  const rank = RANK[order.status] ?? 0;
  const finished = order.status === "served" || order.status === "cancelled";
  return (
    <div className="space-y-5" data-testid="guest-tracker">
      {!finished && version && <QrLive version={version} order={{ id, key }} quietMs={15000} />}
      <header className="text-center">
        <p className="text-xs tracking-widest text-muted-foreground uppercase">KG Cinemas · {order.screenName}</p>
        <p className="mt-2 text-sm text-muted-foreground">Order number</p>
        <p className="text-5xl font-bold tabular-nums" data-testid="guest-order-number">
          {order.number}
        </p>
        <p className="mt-1 text-sm">
          {place.where}
          {place.when ? ` · ${place.when}` : ""}
        </p>
      </header>

      {order.status === "cancelled" ? (
        <div className="flex items-start gap-3 rounded-2xl border border-destructive/40 bg-destructive/10 p-4">
          <XCircle className="size-5 shrink-0 text-destructive" />
          <p className="text-sm">This order was cancelled. Please ask at the counter.</p>
        </div>
      ) : (
        <ol className="grid gap-2" data-testid="guest-status">
          {STEPS.map((s, i) => (
            <li key={s.key} className={cn("flex items-center gap-3 rounded-xl border p-3", i <= rank ? "border-primary/50 bg-primary/5" : "text-muted-foreground")}>
              <s.icon className={cn("size-5", i <= rank && "text-primary")} />
              <span className={cn(i === rank && "font-semibold")}>{s.label}</span>
            </li>
          ))}
        </ol>
      )}

      <section className="rounded-2xl border bg-card p-4">
        <ul className="space-y-1 text-sm">
          {order.items.map((i) => (
            <li key={i.id} className="flex gap-2">
              <span className="w-8 text-right tabular-nums">{i.quantity}×</span>
              <span className="flex-1">{i.name}</span>
              <span className="tabular-nums">{formatRupees(i.pricePaise * i.quantity)}</span>
            </li>
          ))}
        </ul>
        <p className="mt-2 flex justify-between border-t pt-2 font-semibold">
          <span>{order.paid ? "Paid" : "To pay at the counter or on delivery"}</span>
          <span className="tabular-nums">{formatRupees(order.subtotalPaise)}</span>
        </p>
      </section>
      {!finished && <p className="text-center text-xs text-muted-foreground">This page updates by itself. Keep it open, or show the order number at the counter.</p>}
    </div>
  );
}
