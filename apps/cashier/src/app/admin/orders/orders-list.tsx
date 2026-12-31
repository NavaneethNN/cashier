"use client";

import { useState } from "react";
import { Armchair, Check, ChevronDown, Clock, CreditCard, Printer, Search, ShoppingBag, Store, User, X } from "lucide-react";
import { cn } from "cn";
import { acceptQrOrder, deliverQrOrder, finishQrOrder, pickUpQrOrder } from "@/actions/qr-orders";
import { CancelDialog } from "@/components/qr/order-dialogs";
import { useTickets } from "@/components/qr/ticket-tools";
import { minutesSince, useNow } from "@/components/qr/wait-time";
import { useAction } from "@/hooks/use-action";
import { acceptedOf, timeline, type TimelineEntry } from "@/lib/qr/order-view";
import { formatRupees } from "@kg/core/cash";
import { formatDate, formatTime } from "@kg/core/dates";
import { orderPlace } from "@kg/qr/order-place";
import { PAID_VIA_LABEL, type QrCapabilities } from "@kg/qr/order-status";
import type { OrderView } from "@kg/qr/orders";
import { RequestChip } from "@/components/qr/request-chip";
import { type OrderCard, orderCards, requestedParts } from "@kg/qr/routing";
import { Button } from "@kg/ui/button";
import { Input } from "@kg/ui/input";

type Group = "new" | "preparing" | "delivered" | "cancelled";
type Filter = "active" | Group | "all";

const groupOf = (o: OrderView): Group =>
  o.status === "placed" ? "new" : o.status === "served" ? "delivered" : o.status === "cancelled" ? "cancelled" : "preparing";

const FILTERS: { value: Filter; label: string; dot: string }[] = [
  { value: "active", label: "Active queue", dot: "bg-primary" },
  { value: "new", label: "New", dot: "bg-primary" },
  { value: "preparing", label: "Preparing", dot: "bg-sky-500" },
  { value: "delivered", label: "Delivered", dot: "bg-emerald-600" },
  { value: "cancelled", label: "Cancelled", dot: "bg-rose-500" },
  { value: "all", label: "All orders", dot: "bg-slate-400" },
];

const TONE: Record<Group, { label: string; card: string; badge: string; dot: string }> = {
  new: {
    label: "New order",
    card: "border-primary/60 ring-1 ring-primary/30",
    badge: "border-primary/40 bg-primary/10 text-primary",
    dot: "animate-pulse bg-primary",
  },
  preparing: { label: "Preparing", card: "border-sky-500/50", badge: "border-sky-500/40 bg-sky-500/15 text-sky-700", dot: "animate-pulse bg-sky-500" },
  delivered: { label: "Delivered", card: "border-emerald-500/30", badge: "border-emerald-500/40 bg-emerald-500/15 text-emerald-700", dot: "bg-emerald-600" },
  cancelled: { label: "Cancelled", card: "opacity-75", badge: "border-rose-500/40 bg-rose-500/15 text-rose-700", dot: "bg-rose-500" },
};

/** The office's orders, after Srimurugan's Food Orders page: filters with counts, search, one wide row per order. */
export function OrdersList({
  day,
  orders,
  caps,
  sections,
  today,
  pickupStep,
}: {
  day: string;
  orders: OrderView[];
  caps: QrCapabilities;
  sections: Record<string, string>;
  today: boolean;
  pickupStep: boolean;
}) {
  const [filter, setFilter] = useState<Filter>(today ? "active" : "all");
  const [search, setSearch] = useState("");
  const inFilter = (o: OrderView, f: Filter) => f === "all" || (f === "active" ? groupOf(o) === "new" || groupOf(o) === "preparing" : groupOf(o) === f);
  const term = search.trim().toLowerCase().replace(/^#/, "");
  const matches = (o: OrderView) =>
    [String(o.number), o.seat ?? "", o.screenName, o.guestName, o.guestPhone ?? "", ...o.items.map((i) => i.name)].some((v) => v.toLowerCase().includes(term));
  // Open orders oldest first, as they are to be made; finished ones newest first.
  const oldestFirst = filter === "active" || filter === "new" || filter === "preparing";
  const time = (o: OrderView) => new Date(o.createdAt).getTime();
  const shown = orders.filter((o) => inFilter(o, filter) && (!term || matches(o))).sort((a, b) => (oldestFirst ? time(a) - time(b) : time(b) - time(a)));
  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 rounded-lg border bg-card p-3 2xl:flex-row 2xl:items-center 2xl:justify-between">
        <div className="flex gap-1.5 overflow-x-auto pb-1 2xl:pb-0" role="group" aria-label="Order status filter">
          {FILTERS.map((f) => {
            const on = filter === f.value;
            return (
              <button
                key={f.value}
                type="button"
                aria-pressed={on}
                onClick={() => setFilter(f.value)}
                className={cn(
                  "flex min-h-10 shrink-0 items-center gap-2 rounded-md border px-3 text-sm font-semibold",
                  on ? "border-primary bg-primary text-primary-foreground" : "bg-muted/40 text-muted-foreground hover:text-foreground",
                )}
                data-testid={`qr-filter-${f.value}`}
              >
                <span className={cn("size-1.5 rounded-full", on ? "bg-white" : f.dot)} aria-hidden /> {f.label}
                <span className={cn("rounded-full px-2 text-xs font-bold tabular-nums", on ? "bg-white/20" : "bg-card")}>
                  {orders.filter((o) => inFilter(o, f.value)).length}
                </span>
              </button>
            );
          })}
        </div>
        <div className="relative shrink-0 2xl:w-72">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-primary" aria-hidden />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search seat, #number or guest"
            aria-label="Search orders"
            className="h-10 pr-10 pl-9"
            data-testid="qr-orders-search"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch("")}
              aria-label="Clear search"
              className="absolute top-0 right-0 flex size-10 items-center justify-center text-muted-foreground"
            >
              <X className="size-4" />
            </button>
          )}
        </div>
      </div>

      {shown.length === 0 ? (
        <div className="flex min-h-72 flex-col items-center justify-center rounded-lg border border-dashed bg-card p-8 text-center">
          <span className="flex size-16 items-center justify-center rounded-lg border bg-muted/40 text-primary">
            <ShoppingBag className="size-8" aria-hidden />
          </span>
          <p className="mt-4 font-bold">{term ? "No matching orders" : "No orders in this view"}</p>
          <p className="mt-1 max-w-sm text-sm text-muted-foreground">
            {term
              ? "Try the order number, seat or guest name."
              : today
                ? "Orders show here by themselves when guests place them."
                : "Pick another status or day."}
          </p>
        </div>
      ) : (
        <ul className="grid gap-4" data-testid="qr-orders-list">
          {shown.map((o) => (
            <OrderRow key={o.id} order={o} early={o.businessDate !== day} caps={caps} sections={sections} pickupStep={pickupStep} />
          ))}
        </ul>
      )}
    </div>
  );
}

function OrderRow({
  order: o,
  early,
  caps,
  sections,
  pickupStep,
}: {
  order: OrderView;
  early: boolean;
  caps: QrCapabilities;
  sections: Record<string, string>;
  pickupStep: boolean;
}) {
  const [cancelling, setCancelling] = useState(false);
  const [logs, setLogs] = useState(false);
  const tickets = useTickets();
  const group = groupOf(o);
  const tone = TONE[group];
  const open = group === "new" || group === "preparing";
  const place = orderPlace(o);
  const accepted = acceptedOf(o);
  const cancelled = o.events.findLast((e) => e.to === "cancelled");
  const delivered = o.events.findLast((e) => e.to === "served");
  const events = timeline(o, sections);
  const count = o.items.reduce((n, i) => n + i.quantity, 0);
  const several = o.parts.length > 1;
  const requested = open ? requestedParts(o) : [];
  return (
    <li className={cn("rounded-lg border bg-card p-4 shadow-sm sm:p-5", tone.card)} data-testid={`qr-order-${o.number}`}>
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0 space-y-2">
          <div className="flex flex-wrap items-center gap-2 sm:gap-3">
            <span className="font-mono text-sm font-bold text-primary">#{o.number}</span>
            <span
              className={cn("inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-sm font-semibold", tone.badge)}
              data-testid="qr-order-status"
            >
              <span className={cn("size-1.5 rounded-full", tone.dot)} aria-hidden /> {tone.label}
            </span>
            {early && (
              <span className="rounded-full border border-amber-400 bg-amber-50 px-2.5 py-0.5 text-sm font-semibold text-amber-900">
                From {formatDate(o.businessDate)}
              </span>
            )}
            <Elapsed at={o.createdAt} />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="flex items-center gap-2 rounded-md border border-primary/40 bg-primary/10 px-3 py-1.5 text-sm font-bold text-primary">
              {o.delivery === "collect" ? <Store className="size-4 shrink-0" aria-hidden /> : <Armchair className="size-4 shrink-0" aria-hidden />}{" "}
              {place.where}
            </span>
            {o.delivery === "interval" && <span className="text-xs font-semibold text-amber-800">{place.when}</span>}
            <span className="text-xs text-muted-foreground">
              Guest: <strong className="text-foreground">{o.guestName}</strong>
              {o.guestPhone && ` · ${o.guestPhone}`}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2 pt-1">
            {accepted ? (
              <Who tone="border-sky-500/40 bg-sky-500/10 text-sky-700" text="Accepted by" by={accepted.by} at={accepted.at} />
            ) : group === "new" ? (
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-primary/30 bg-primary/10 px-2.5 py-1 text-xs text-primary">
                <Clock className="size-3.5" aria-hidden /> Awaiting staff acceptance
              </span>
            ) : null}
            {group === "delivered" && delivered && (
              <Who tone="border-emerald-500/40 bg-emerald-500/10 text-emerald-700" text="Delivered by" by={delivered.by} at={delivered.at} />
            )}
            {cancelled && <Who tone="border-rose-500/40 bg-rose-500/10 text-rose-700" text="Cancelled by" by={cancelled.by} at={cancelled.at} />}
            {o.refund && (
              <span
                className={cn(
                  "rounded-lg border px-2.5 py-1 text-xs font-medium",
                  o.refund.given ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-700" : "border-amber-400 bg-amber-50 text-amber-900",
                )}
                data-testid="qr-order-refund"
              >
                {o.refund.given ? `${formatRupees(o.refund.paise)} given back in cash` : `Give back ${formatRupees(o.refund.paise)} in cash`}
              </span>
            )}
          </div>
          {o.cancelReason && <p className="text-xs text-rose-700">Reason: {o.cancelReason}</p>}
          {o.notes && <p className="rounded-md bg-amber-50 px-2 py-1 text-xs font-medium text-amber-900">Note: {o.notes}</p>}
        </div>

        <div className="flex flex-col gap-3 lg:shrink-0 lg:items-end">
          <div className="flex items-center justify-between gap-3 rounded-md border bg-muted/40 px-3.5 py-1.5 lg:block lg:text-right">
            <p className="text-sm font-medium">{o.paid ? `Paid · ${PAID_VIA_LABEL[o.paymentMethod ?? "cash"]}` : "Not paid"}</p>
            <p className={cn("text-base font-extrabold tabular-nums", o.paid ? "text-primary" : "text-red-700")}>
              {formatRupees(o.subtotalPaise - o.discountPaise)}
            </p>
            {o.discountPaise > 0 && (
              <p className="text-xs text-muted-foreground" data-testid="order-discount">
                {formatRupees(o.subtotalPaise)} less {formatRupees(o.discountPaise)} spend target off
              </p>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2 lg:max-w-xl lg:justify-end">
            {caps.changes && open && orderCards([o], null, pickupStep).map((c) => <RowStep key={c.partNo ?? 0} card={c} sections={sections} />)}
            {tickets && (
              <Button
                variant="outline"
                size="lg"
                onClick={() =>
                  tickets.open(
                    o.id,
                    o.parts.map((p) => p.partNo),
                  )
                }
                data-testid={`qr-order-${o.number}-ticket`}
              >
                <Printer /> Print KOT
              </Button>
            )}
            {caps.cancels && open && (
              <Button
                variant="outline"
                size="lg"
                className="border-rose-500/30 bg-rose-500/10 text-rose-700 hover:bg-rose-500/20 hover:text-rose-700"
                onClick={() => setCancelling(true)}
                data-testid={`qr-order-${o.number}-cancel`}
              >
                <X /> Cancel
              </Button>
            )}
          </div>
        </div>
      </div>

      <div className="mt-4 border-t pt-3">
        <p className="mb-2 text-xs font-bold tracking-wide text-muted-foreground uppercase">Items ({count})</p>
        <ul className="flex flex-wrap gap-2">
          {o.items.map((i) => (
            <li key={i.id} className="inline-flex items-center gap-2 rounded-md border bg-muted/40 px-3 py-1.5 text-xs">
              <span className="flex h-5 min-w-5 items-center justify-center rounded bg-primary/15 px-1 font-bold text-primary tabular-nums">{i.quantity}×</span>
              <span className="font-semibold">{i.name}</span>
              {several && i.prepSectionId && <span className="rounded border bg-card px-1.5 py-0.5 text-muted-foreground">{sections[i.prepSectionId]}</span>}
              {requested
                .filter((p) => p.partNo === i.partNo)
                .map((p) => (
                  <RequestChip key={p.partNo} part={p} section={(p.sectionId && sections[p.sectionId]) || "another section"} className="text-xs" />
                ))}
              {i.notes && <span className="text-amber-800">“{i.notes}”</span>}
            </li>
          ))}
        </ul>
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t pt-3 text-xs text-muted-foreground">
        {o.razorpayPaymentId ? (
          <span className="flex min-w-0 items-center gap-1.5">
            <CreditCard className="size-3.5 shrink-0 text-primary" aria-hidden /> Payment ID:{" "}
            <code className="truncate rounded bg-muted px-1.5 py-0.5 text-primary">{o.razorpayPaymentId}</code>
          </span>
        ) : (
          <span />
        )}
        <Button variant="outline" size="sm" aria-expanded={logs} onClick={() => setLogs(!logs)} data-testid={`qr-order-${o.number}-logs`}>
          <Clock /> {logs ? "Hide order log" : `Order log (${events.length})`} <ChevronDown className={cn("transition-transform", logs && "rotate-180")} />
        </Button>
      </div>
      {logs && <Log events={events} />}
      <CancelDialog order={o} partNo={null} open={cancelling} onClose={() => setCancelling(false)} />
    </li>
  );
}

/** The next step of an order, or of one section's part of it. */
function RowStep({ card: c, sections }: { card: OrderCard<OrderView>; sections: Record<string, string> }) {
  const accept = useAction(acceptQrOrder);
  const finish = useAction(finishQrOrder);
  const deliver = useAction(deliverQrOrder);
  const pickUp = useAction(pickUpQrOrder);
  const pending = pickUp.pending || accept.pending || finish.pending || deliver.pending;
  const o = c.order;
  if (c.step === null || c.step === "wait") return null;
  const step = c.step;
  const nameOf = (nos: readonly number[]) =>
    [...new Set(o.parts.filter((p) => nos.includes(p.partNo)).map((p) => (p.sectionId && sections[p.sectionId]) || "Section"))].join(", ");
  const label = {
    accept: "Start Prep",
    done: `${nameOf(c.stepParts)} ready`,
    pickup: "Picked up, order ready",
    call: "Ready to collect",
    deliver: o.delivery === "collect" ? "Mark Collected" : "Mark Delivered",
  }[step];
  const run = () => {
    if (step === "accept") return accept.run({ id: o.id, partNos: c.stepParts });
    if (step === "pickup") return pickUp.run({ id: o.id });
    if (step !== "deliver") return finish.run({ id: o.id, partNos: c.stepParts });
    return deliver.run({ id: o.id, partNo: c.partNo });
  };
  return (
    <Button
      size="lg"
      disabled={pending}
      onClick={run}
      className={cn("font-bold", (step === "deliver" || step === "call" || step === "pickup") && "bg-emerald-600 text-white hover:bg-emerald-700")}
      data-testid={`qr-order-${o.number}${c.partNo === null ? "" : `-part-${c.partNo}`}-${step}`}
    >
      {step === "accept" ? <Clock /> : <Check />} {pending ? "Saving…" : `${c.partNo !== null ? `${nameOf([c.partNo])}: ` : ""}${label}`}
    </Button>
  );
}

function Who({ tone, text, by, at }: { tone: string; text: string; by: string | null; at: Date }) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs", tone)}>
      <User className="size-3.5" aria-hidden />
      <span>
        {text} <strong className="text-foreground">{by ?? "Staff"}</strong> · {formatTime(at)}
      </span>
    </span>
  );
}

function Elapsed({ at }: { at: Date }) {
  const now = useNow();
  const m = now === null ? null : minutesSince(at, now);
  const ago = m === null ? "" : m < 1 ? "Just now" : m < 60 ? `${m}m ago` : m < 1440 ? `${Math.floor(m / 60)}h ${m % 60}m ago` : "";
  return <span className="text-xs font-medium text-muted-foreground tabular-nums">{ago ? `${ago} (${formatTime(at)})` : formatTime(at)}</span>;
}

const LOG_TONE: Record<TimelineEntry["kind"], string> = {
  placed: "text-primary",
  accepted: "text-sky-700",
  done: "text-sky-700",
  delivered: "text-emerald-700",
  cancelled: "text-rose-700",
};

function Log({ events }: { events: TimelineEntry[] }) {
  return (
    <ol className="relative mt-3 space-y-4 rounded-lg border bg-muted/40 p-4 text-xs" data-testid="qr-order-log">
      {events.map((e, i) => (
        <li key={i} className="grid grid-cols-[1rem_1fr] gap-3">
          <span className={cn("mt-0.5 flex size-4 items-center justify-center rounded-full border border-current bg-card", LOG_TONE[e.kind])} aria-hidden>
            <span className="size-1.5 rounded-full bg-current" />
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <p>
                <strong className={LOG_TONE[e.kind]}>{e.title}</strong>
                {e.by && (
                  <span className="text-muted-foreground">
                    {" "}
                    · {e.kind === "placed" ? "Guest" : "Staff"}: <strong className="text-foreground">{e.by}</strong>
                  </span>
                )}
              </p>
              <span className="text-muted-foreground tabular-nums">{formatTime(e.at)}</span>
            </div>
            {e.note && <p className="mt-1 rounded-md border bg-card p-2">{e.note}</p>}
          </div>
        </li>
      ))}
    </ol>
  );
}
