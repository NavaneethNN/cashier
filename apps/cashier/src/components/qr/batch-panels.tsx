"use client";

import { useEffect, useState } from "react";
import { Eye, Layers, MoreHorizontal, Printer, Timer } from "lucide-react";
import { toast } from "sonner";
import { cn } from "cn";
import { printQrBatch } from "@/actions/qr-batches";
import { Button } from "@kg/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@kg/ui/dialog";
import { useLiveHold } from "@kg/ui/hooks/use-live-hold";
import { type GroupKot, kotLines, type StaffKot } from "@/lib/qr/batch-kot";
import type { BatchMode, BatchState } from "@kg/qr/batches";
import type { QrCapabilities } from "@kg/qr/order-status";
import type { OrderView } from "@kg/qr/orders";
import type { OrderCard } from "@kg/qr/routing";
import { QrOrderCard, StepButton } from "./order-card";
import { TicketPaper } from "./ticket-paper";
import { useTickets } from "./ticket-tools";

type Card = OrderCard<OrderView>;

/** One Interval Mode or timer mode group, as the screen gets it. */
export type BatchView = {
  key: string;
  runId: string;
  windowNo: number;
  sectionId: string;
  sectionName: string;
  mode: BatchMode;
  /** "8:00 pm". */
  from: string;
  to: string;
  state: BatchState;
  printed: boolean;
  cards: Card[];
  /** The KOTs as they would print now. */
  preview: { staff: StaffKot; group: GroupKot };
};

/** Before printing by itself: a moment for an order paid right at the close to arrive. */
const AUTO_PRINT_DELAY_MS = 3000;
const cardKey = (c: Card) => `${c.order.id}:${c.partNo ?? 0}`;
/** Where an order goes, in a word or two: the seat, Collect, or the section it is made for. */
const placeOf = (o: OrderView) =>
  o.guestName === "" ? `For ${o.serveSectionName ?? "another section"}` : o.delivery === "collect" ? "Collect" : (o.seat ?? "-");

/**
 * The groups of Interval Mode and timer mode, apart from the orders that came in one by one. A
 * group collects orders until it closes; then its KOTs print (by themselves on the screen that
 * prints this section's tickets, else with a tap) and its orders are accepted together. Its orders
 * stay in it until they are delivered.
 */
export function BatchPanels({
  batches,
  caps,
  sections,
  showSection,
}: {
  batches: BatchView[];
  caps: QrCapabilities;
  sections: Record<string, string>;
  showSection: boolean;
}) {
  const tickets = useTickets();
  const [busy, setBusy] = useState<string | null>(null);
  const [preview, setPreview] = useState<BatchView | null>(null);
  useLiveHold(busy !== null);
  // Groups this screen already tried to print by itself.
  const [tried, setTried] = useState<string[]>([]);

  const print = async (b: BatchView, once: boolean) => {
    if (!tickets) return;
    setBusy(b.key);
    try {
      const r = await printQrBatch({ runId: b.runId, windowNo: b.windowNo, once });
      if (!r.ok) throw new Error(r.error);
      if (!r.data?.print || !r.data.staff || !r.data.group) return;
      await tickets.printKots([r.data.staff, r.data.group], b.sectionId);
      const n = r.data.accepted ?? 0;
      toast.success(n ? `KOTs printed. ${n} ${n === 1 ? "order" : "orders"} accepted.` : "KOTs printed again.");
      if (r.data.skipped) toast.info(`${r.data.skipped} ${r.data.skipped === 1 ? "order was" : "orders were"} changed by someone else and left as they are.`);
    } catch (e) {
      toast.error(`The KOTs didn't print. ${e instanceof Error ? e.message : ""} Tap Print KOTs to try again.`);
    } finally {
      setBusy(null);
    }
  };

  // A group that closed with orders to accept prints by itself, once, on a screen set to print this section's tickets.
  const next = batches.find((b) => b.state === "ready" && !b.printed && !tried.includes(b.key) && tickets?.printsByItself(b.sectionId));
  const nextKey = next?.key;
  useEffect(() => {
    if (!next || busy) return;
    const timer = setTimeout(() => {
      setTried((t) => [...t, next.key]);
      void print(next, true);
    }, AUTO_PRINT_DELAY_MS);
    return () => clearTimeout(timer);
    // Only a new group to print (or the screen becoming free) starts the wait again.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `next` and `print` are new on every render; `nextKey` says when the group is another one
  }, [nextKey, busy]);

  if (batches.length === 0) return null;
  return (
    <section aria-label="Interval groups" className="grid gap-3" data-testid="qr-batches">
      {batches.map((b) => (
        <BatchPanel
          key={b.key}
          batch={b}
          caps={caps}
          sections={sections}
          showSection={showSection}
          busy={busy === b.key}
          canPrint={!!tickets && b.state !== "collecting"}
          onPrint={() => print(b, false)}
          onPreview={() => setPreview(b)}
        />
      ))}
      <Dialog open={preview !== null} onOpenChange={(o) => !o && setPreview(null)}>
        <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-xl">
          {preview && (
            <div className="grid gap-4" data-testid="qr-batch-preview">
              <DialogHeader>
                <DialogTitle>
                  KOTs for {preview.from} to {preview.to}
                </DialogTitle>
                <DialogDescription>
                  {preview.state === "collecting" ? "The group is still taking orders, so these may grow." : "This is what prints."}
                </DialogDescription>
              </DialogHeader>
              <div className="grid gap-3 sm:grid-cols-2">
                {[preview.preview.staff, preview.preview.group].map((k) => (
                  <div key={k.kind} className="overflow-x-auto rounded-xl border bg-muted/50 p-3">
                    <div className="mx-auto w-fit bg-white p-3 shadow-sm">
                      <TicketPaper lines={kotLines(k, "58mm", { ascii: false })} paper="58mm" className="text-[10px] sm:text-[11px]" />
                    </div>
                  </div>
                ))}
              </div>
              <DialogFooter>
                <Button variant="outline" onClick={() => setPreview(null)}>
                  Close
                </Button>
              </DialogFooter>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </section>
  );
}

const STATE = {
  collecting: { label: "Taking orders", tone: "bg-indigo-100 text-indigo-900", border: "border-indigo-400" },
  ready: { label: "Closed", tone: "bg-amber-100 text-amber-900", border: "border-amber-400" },
  accepted: { label: "Deliver", tone: "bg-emerald-100 text-emerald-900", border: "border-emerald-500" },
} as const;

/**
 * One group, made for the rush: a line of what to make in total, one big button when it closes,
 * and then one row per order (arrival order, as on the staff KOT) with its seat and one button.
 */
function BatchPanel({
  batch: b,
  caps,
  sections,
  showSection,
  busy,
  canPrint,
  onPrint,
  onPreview,
}: {
  batch: BatchView;
  caps: QrCapabilities;
  sections: Record<string, string>;
  showSection: boolean;
  busy: boolean;
  canPrint: boolean;
  onPrint: () => void;
  onPreview: () => void;
}) {
  const [more, setMore] = useState<Card | null>(null);
  const waiting = b.cards.filter((c) => c.stage === "new").length;
  const { label, tone, border } = STATE[b.state];
  const items = b.preview.group.items;
  const Icon = b.mode === "interval" ? Layers : Timer;
  const print = canPrint && caps.changes;
  return (
    <article className={cn("overflow-hidden rounded-lg border-2 bg-card shadow-sm", border)} data-testid={`qr-batch-${b.key}`}>
      <header className="flex items-center gap-3 px-3 pt-3 sm:px-4">
        <Icon className="size-7 shrink-0 text-indigo-700" aria-hidden />
        <div className="min-w-0 flex-1">
          <h2 className="text-lg leading-tight font-bold">
            {showSection ? `${b.sectionName}: ` : ""}
            {b.mode === "interval" ? "Interval group" : "Timer group"}
          </h2>
          <p className="text-sm text-muted-foreground">
            {b.from} to {b.to}
            {b.printed ? " · KOTs printed" : ""}
          </p>
        </div>
        <span className={cn("rounded-md px-2.5 py-1 text-sm font-bold", tone)}>{label}</span>
        <span className="rounded-lg bg-foreground px-3 py-1 text-2xl font-bold text-background tabular-nums" aria-label={`${b.cards.length} orders`}>
          {b.cards.length}
        </span>
      </header>

      {/* What to make, added up, as the group KOT says, until the KOTs are out. */}
      {items.length > 0 && b.state !== "accepted" && (
        <ul className="flex flex-wrap gap-2 px-3 pt-3 sm:px-4" aria-label="To make" data-testid="qr-batch-items">
          {items.map((i) => (
            <li key={i.name} className="flex items-center gap-2 rounded-md border bg-muted/40 py-1 pr-2.5 pl-1">
              <span className="flex h-8 min-w-8 items-center justify-center rounded bg-foreground px-1.5 text-lg font-bold text-background tabular-nums">
                {i.quantity}
              </span>
              <span className="font-semibold">{i.name}</span>
            </li>
          ))}
        </ul>
      )}

      {b.state === "ready" && print && (
        <div className="px-3 pt-3 sm:px-4">
          <button
            type="button"
            disabled={busy}
            onClick={onPrint}
            className="flex min-h-16 w-full items-center justify-center gap-3 rounded-lg bg-amber-400 px-4 text-xl font-bold text-slate-900 shadow-sm transition active:scale-[0.99] disabled:opacity-60 [&_svg]:size-7"
            data-testid="qr-batch-print"
          >
            <Printer aria-hidden /> {busy ? "Printing…" : `Print KOTs and accept ${waiting} ${waiting === 1 ? "order" : "orders"}`}
          </button>
        </div>
      )}

      {b.state === "accepted" ? (
        <ol className="mt-3 divide-y border-t" data-testid="qr-batch-rows">
          {b.cards.map((c) => (
            <BatchRow key={cardKey(c)} card={c} caps={caps} sections={sections} onMore={() => setMore(c)} />
          ))}
        </ol>
      ) : (
        <ol className="mt-3 flex flex-wrap gap-2 border-t bg-muted/40 p-3 sm:px-4" aria-label="Orders in this group">
          {b.cards.map((c) => (
            <li key={cardKey(c)} className="rounded-md border bg-card px-2.5 py-1.5 text-base font-bold tabular-nums">
              #{c.order.number} <span className="font-semibold text-muted-foreground">{placeOf(c.order)}</span>
            </li>
          ))}
        </ol>
      )}

      {b.state !== "collecting" && (
        <footer className="flex flex-wrap justify-end gap-2 border-t px-3 py-2 sm:px-4">
          <Button variant="ghost" onClick={onPreview} data-testid="qr-batch-preview-open">
            <Eye /> See KOTs
          </Button>
          {print && b.state === "accepted" && (
            <Button variant="ghost" disabled={busy} onClick={onPrint} data-testid="qr-batch-print">
              <Printer /> {busy ? "Printing…" : "Print KOTs again"}
            </Button>
          )}
        </footer>
      )}

      <Dialog open={more !== null} onOpenChange={(o) => !o && setMore(null)}>
        <DialogContent className="max-h-[92dvh] overflow-y-auto p-0 sm:max-w-md">
          <DialogTitle className="sr-only">Order {more?.order.number}</DialogTitle>
          {more && (
            <ul>
              <QrOrderCard card={more} caps={caps} sections={sections} />
            </ul>
          )}
        </DialogContent>
      </Dialog>
    </article>
  );
}

/** One order of an accepted group: number, seat and what to bring, with its one button. Details and Cancel are under More. */
function BatchRow({ card: c, caps, sections, onMore }: { card: Card; caps: QrCapabilities; sections: Record<string, string>; onMore: () => void }) {
  const o = c.order;
  const shown = c.partNo === null ? o.parts : o.parts.filter((p) => p.partNo === c.partNo);
  const items = o.items.filter((i) => shown.some((p) => p.partNo === i.partNo && p.status !== "cancelled"));
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-3 sm:flex-nowrap sm:px-4" data-testid={`qr-batch-row-${o.number}`}>
      <button type="button" onClick={onMore} className="flex min-w-0 flex-1 items-center gap-3 text-left" aria-label={`Order ${o.number}, more`}>
        <span className="w-12 shrink-0 text-lg font-bold text-muted-foreground tabular-nums">#{o.number}</span>
        <span className="min-w-0">
          <span className="block text-2xl leading-tight font-bold break-words">{placeOf(o)}</span>
          <span className="block truncate text-sm text-muted-foreground">
            {[o.guestName && o.screenName, items.map((i) => `${i.quantity} ${i.name}`).join(", ")].filter(Boolean).join(" · ")}
          </span>
        </span>
        <MoreHorizontal className="ml-auto size-5 shrink-0 text-muted-foreground" aria-hidden />
      </button>
      <div className="w-full sm:w-64 sm:shrink-0">
        <StepButton card={c} caps={caps} sections={sections} printButton={false} />
      </div>
    </li>
  );
}
