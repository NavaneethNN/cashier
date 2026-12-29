"use client";

import { useEffect, useState } from "react";
import { ChevronDown, ChevronUp, Eye, Layers, Printer, Timer } from "lucide-react";
import { toast } from "sonner";
import { cn } from "cn";
import { printQrBatch } from "@/actions/qr-batches";
import { Button } from "@kg/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@kg/ui/dialog";
import { useLiveHold } from "@kg/ui/hooks/use-live-hold";
import { type GroupKot, kotLines, type StaffKot } from "@/lib/qr/batch-kot";
import { destination } from "@/lib/qr/order-view";
import type { BatchMode, BatchState } from "@kg/qr/batches";
import type { QrCapabilities } from "@kg/qr/order-status";
import type { OrderView } from "@kg/qr/orders";
import type { OrderCard } from "@kg/qr/routing";
import { QrOrderCard } from "./order-card";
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

/**
 * The groups of Interval Mode and timer mode, apart from the orders that came in one by one. A
 * group collects orders until it closes; then its KOTs print (by themselves on the screen that
 * prints this section's tickets, else with a tap) and its orders are accepted together. Its orders
 * stay in it until they are delivered.
 */
export function BatchPanels({ batches, caps, sections, showSection }: { batches: BatchView[]; caps: QrCapabilities; sections: Record<string, string>; showSection: boolean }) {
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nextKey, busy]);

  if (batches.length === 0) return null;
  return (
    <section aria-label="Interval groups" className="grid gap-3" data-testid="qr-batches">
      {batches.map((b) => (
        <BatchPanel key={b.key} batch={b} caps={caps} sections={sections} showSection={showSection} busy={busy === b.key} canPrint={!!tickets && b.state !== "collecting"} onPrint={() => print(b, false)} onPreview={() => setPreview(b)} />
      ))}
      <Dialog open={preview !== null} onOpenChange={(o) => !o && setPreview(null)}>
        <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-xl">
          {preview && (
            <div className="grid gap-4" data-testid="qr-batch-preview">
              <DialogHeader>
                <DialogTitle>
                  KOTs for {preview.from} to {preview.to}
                </DialogTitle>
                <DialogDescription>{preview.state === "collecting" ? "The group is still taking orders, so these may grow." : "This is what prints."}</DialogDescription>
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
  ready: { label: "Closed: print and accept", tone: "bg-amber-100 text-amber-900", border: "border-amber-400" },
  accepted: { label: "Accepted", tone: "bg-primary/10 text-primary", border: "border-primary/40" },
} as const;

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
  // A group still collecting, or a big one, starts folded: a line per order is enough at a glance.
  const [open, setOpen] = useState(b.state !== "collecting" && b.cards.length <= 6);
  const waiting = b.cards.filter((c) => c.stage === "new").length;
  const { label, tone, border } = STATE[b.state];
  const items = b.preview.group.items;
  const Icon = b.mode === "interval" ? Layers : Timer;
  return (
    <article className={cn("rounded-lg border-2 bg-card shadow-sm", border)} data-testid={`qr-batch-${b.key}`}>
      <header className="flex flex-wrap items-center gap-3 p-3 sm:p-4">
        <Icon className="size-7 shrink-0 text-indigo-700" aria-hidden />
        <div className="min-w-0 flex-1">
          <h2 className="text-lg font-bold">
            {showSection ? `${b.sectionName}: ` : ""}
            {b.mode === "interval" ? "Interval group" : "Timer group"} {b.from} to {b.to}
          </h2>
          <p className="text-sm text-muted-foreground">
            {b.cards.length} {b.cards.length === 1 ? "order" : "orders"}
            {waiting > 0 && b.state !== "collecting" ? `, ${waiting} to accept` : ""}
            {b.printed ? ", KOTs printed" : ""}
          </p>
        </div>
        <span className={cn("rounded-md px-2.5 py-1 text-sm font-bold", tone)}>{label}</span>
      </header>

      {items.length > 0 && (
        <p className="border-t px-3 py-2 text-sm sm:px-4" data-testid="qr-batch-items">
          <span className="font-semibold">To make: </span>
          {items.map((i) => `${i.quantity} x ${i.name}`).join(", ")}
        </p>
      )}

      <div className="flex flex-wrap gap-2 border-t p-3 sm:px-4">
        {canPrint && caps.changes && (
          <Button size="lg" disabled={busy} onClick={onPrint} className={cn(b.state === "ready" && "bg-amber-500 text-slate-900 hover:bg-amber-500/90")} data-testid="qr-batch-print">
            <Printer /> {busy ? "Printing…" : waiting > 0 ? "Print KOTs and accept" : "Print KOTs again"}
          </Button>
        )}
        <Button size="lg" variant="outline" onClick={onPreview} data-testid="qr-batch-preview-open">
          <Eye /> See KOTs
        </Button>
        <Button size="lg" variant="outline" onClick={() => setOpen(!open)} aria-expanded={open} data-testid="qr-batch-toggle">
          {open ? <ChevronUp /> : <ChevronDown />} {open ? "Fold orders" : "Show orders"}
        </Button>
      </div>

      {open ? (
        <ul className="grid gap-4 rounded-b-lg bg-slate-200/70 p-3 sm:p-4 lg:grid-cols-2 xl:grid-cols-3">
          {b.cards.map((c) => (
            <QrOrderCard key={cardKey(c)} card={c} caps={caps} sections={sections} />
          ))}
        </ul>
      ) : (
        <ol className="flex flex-wrap gap-2 rounded-b-lg border-t bg-muted/40 p-3 sm:px-4">
          {b.cards.map((c) => (
            <li key={cardKey(c)} className={cn("rounded-md border bg-card px-2 py-1 text-sm font-semibold tabular-nums", c.stage === "new" ? "border-amber-400" : "border-primary/40")}>
              #{c.order.number} <span className="font-normal text-muted-foreground">{destination(c.order).big}</span>
            </li>
          ))}
        </ol>
      )}
    </article>
  );
}
