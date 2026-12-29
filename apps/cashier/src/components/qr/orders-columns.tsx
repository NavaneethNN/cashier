"use client";

import { useState } from "react";
import { Bell, Check, PackageCheck, X } from "lucide-react";
import { cn } from "cn";
import { destination } from "@/lib/qr/order-view";
import type { QrCapabilities } from "@kg/qr/order-status";
import type { OrderView } from "@kg/qr/orders";
import type { OrderCard } from "@kg/qr/routing";
import { QrOrderCard } from "./order-card";

type Tab = "new" | "making";
type Card = OrderCard<OrderView>;
const cardKey = (c: Card) => `${c.order.id}:${c.partNo ?? 0}`;

const COLUMN = {
  new: {
    no: 1,
    title: "New orders",
    tab: "New",
    text: "Tap Accept, then make the food",
    empty: "No new orders",
    hint: "You will hear a sound when an order comes.",
  },
  making: {
    no: 2,
    title: "Preparing",
    tab: "Preparing",
    text: "Tap Delivered after giving food to the guest",
    empty: "Nothing to deliver",
    hint: "Accepted orders will show here.",
  },
} as const;

/** The two steps side by side (tabs on a phone): new orders, then the ones being prepared. */
export function OrdersColumns({ cards, caps, sections }: { cards: Card[]; caps: QrCapabilities; sections: Record<string, string> }) {
  const lists = {
    new: cards.filter((c) => c.stage === "new"),
    making: [...cards.filter((c) => c.step === "pickup"), ...cards.filter((c) => c.stage === "making" && c.step !== "pickup")],
  };
  const elsewhere = cards.filter((c) => c.stage === "elsewhere");
  const [tab, setTab] = useState<Tab>("new");
  // New orders already looked at; one that comes in while Preparing is open is announced.
  const [seen, setSeen] = useState<string[]>([]);
  const open = (t: Tab) => {
    setSeen(lists.new.map(cardKey));
    setTab(t);
  };
  const notice = tab === "making" ? lists.new.find((c) => !seen.includes(cardKey(c))) : undefined;
  // Another section finished its items: say so while the phone shows New.
  const fetch = tab === "new" ? lists.making.filter((c) => c.step === "pickup") : [];

  return (
    <>
      <div className="grid grid-cols-2 gap-2 lg:hidden" role="tablist" aria-label="Orders">
        {(["new", "making"] as const).map((t) => (
          <button
            key={t}
            type="button"
            role="tab"
            aria-selected={tab === t}
            onClick={() => open(t)}
            className={cn(
              "flex min-h-14 items-center justify-center gap-2 rounded-lg border-2 text-lg font-bold",
              tab !== t
                ? "bg-card text-muted-foreground"
                : t === "new"
                  ? "border-amber-400 bg-amber-400 text-slate-900"
                  : "border-primary bg-primary text-primary-foreground",
            )}
            data-testid={`qr-tab-${t}`}
          >
            {COLUMN[t].tab}
            <span className={cn("rounded-md px-2 tabular-nums", tab === t ? "bg-white/30" : "bg-muted")}>{lists[t].length}</span>
          </button>
        ))}
      </div>

      <div className="grid flex-1 gap-4 lg:grid-cols-2">
        {(["new", "making"] as const).map((t) => (
          <section
            key={t}
            aria-label={COLUMN[t].title}
            className={cn("min-w-0 flex-col lg:flex", tab === t ? "flex" : "hidden")}
            data-testid={`qr-column-${t}`}
          >
            <header className={cn("flex items-center gap-3 rounded-t-lg border-b-4 bg-card px-4 py-3", t === "new" ? "border-amber-400" : "border-primary")}>
              <span
                className={cn(
                  "flex size-9 shrink-0 items-center justify-center rounded-full text-lg font-bold text-white",
                  t === "new" ? "bg-amber-500" : "bg-primary",
                )}
              >
                {COLUMN[t].no}
              </span>
              <div className="min-w-0 flex-1">
                <h2 className="text-xl font-bold">{COLUMN[t].title}</h2>
                {caps.changes && <p className="text-sm text-muted-foreground">{COLUMN[t].text}</p>}
              </div>
              <span
                className={cn(
                  "rounded-lg px-3 py-1 text-2xl font-bold tabular-nums",
                  t === "new" ? "bg-amber-100 text-amber-800" : "bg-primary/10 text-primary",
                )}
              >
                {lists[t].length}
              </span>
            </header>
            <div className="flex-1 space-y-4 rounded-b-lg bg-slate-200/70 p-3 sm:p-4">
              {lists[t].length > 0 ? (
                <ul className="space-y-4">
                  {lists[t].map((c) => (
                    <QrOrderCard key={cardKey(c)} card={c} caps={caps} sections={sections} />
                  ))}
                </ul>
              ) : (
                <div className="flex flex-col items-center py-16 text-center">
                  <span className="flex size-16 items-center justify-center rounded-full bg-card text-muted-foreground shadow-sm [&_svg]:size-8">
                    {t === "new" ? <Bell aria-hidden /> : <Check aria-hidden />}
                  </span>
                  <p className="mt-3 text-lg font-semibold">{COLUMN[t].empty}</p>
                  {(t === "making" || caps.changes) && <p className="mt-1 text-muted-foreground">{COLUMN[t].hint}</p>}
                </div>
              )}
              {t === "making" && elsewhere.length > 0 && (
                <div className="rounded-lg border bg-card p-3" data-testid="qr-elsewhere">
                  <p className="text-sm font-semibold text-muted-foreground">Ready, waiting to be picked up</p>
                  <ul className="mt-2 flex flex-wrap gap-2">
                    {elsewhere.map((c) => (
                      <li
                        key={cardKey(c)}
                        className="flex items-center gap-1 rounded-md border border-emerald-600/50 px-2 py-1 font-bold text-emerald-700 tabular-nums"
                      >
                        <Check className="size-4" aria-hidden /> #{c.order.number}
                        {c.order.serveSectionName && <span className="font-medium">{c.order.serveSectionName}</span>}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </section>
        ))}
      </div>

      {fetch.length > 0 && (
        <button
          type="button"
          onClick={() => open("making")}
          className="fixed inset-x-3 bottom-[calc(var(--work-bar)+0.75rem)] z-50 mx-auto flex max-w-xl items-center gap-3 rounded-lg border-2 border-emerald-600 bg-card p-4 text-left shadow-xl lg:hidden"
          data-testid="qr-pickup-notice"
        >
          <PackageCheck className="size-8 shrink-0 text-emerald-600" aria-hidden />
          <span className="min-w-0 flex-1">
            <span className="block text-lg font-bold">
              Pick up from {[...new Set(fetch.flatMap((c) => c.waitingOn))].map((s) => (s && sections[s]) || "another section").join(" and ")}
            </span>
            <span className="block truncate text-muted-foreground">
              {fetch.map((c) => `#${c.order.number}${c.order.seat ? ` for seat ${c.order.seat}` : ""}`).join(", ")}
            </span>
          </span>
          <span className="font-bold text-primary">Show</span>
        </button>
      )}

      {notice && (
        <aside
          role="status"
          className="fixed inset-x-3 bottom-[calc(var(--work-bar)+0.75rem)] z-50 mx-auto max-w-xl rounded-lg border-2 border-amber-400 bg-card p-4 shadow-xl lg:hidden"
          data-testid="qr-new-notice"
        >
          <div className="flex items-center gap-3">
            <span className="flex size-12 shrink-0 items-center justify-center rounded-full bg-amber-100 text-amber-700">
              <Bell className="size-6" aria-hidden />
            </span>
            <div className="min-w-0 flex-1">
              <p className="font-bold text-amber-800">New order</p>
              <p className="truncate text-2xl font-bold">{notice.order.seat ? `Seat ${notice.order.seat}` : destination(notice.order).big}</p>
            </div>
            <button
              type="button"
              onClick={() => setSeen(lists.new.map(cardKey))}
              aria-label="Close"
              className="flex size-12 items-center justify-center rounded-md hover:bg-muted"
            >
              <X className="size-6" />
            </button>
          </div>
          <button type="button" onClick={() => open("new")} className="mt-3 min-h-14 w-full rounded-lg bg-amber-400 text-xl font-bold text-slate-900">
            Show new orders
          </button>
        </aside>
      )}
    </>
  );
}
