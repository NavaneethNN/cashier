"use client";

import { useState } from "react";
import { Ban, Check, ChefHat, HandPlatter, Printer, Wallet } from "lucide-react";
import { cn } from "cn";
import { cancelQrOrder, handOverQrOrder, moveQrOrder, payQrOrder } from "@/actions/qr-orders";
import { Field } from "@kg/ui/field";
import { Badge } from "@kg/ui/badge";
import { Button } from "@kg/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@kg/ui/dialog";
import { Textarea } from "@kg/ui/textarea";
import { useAction } from "@/hooks/use-action";
import { formatRupees } from "@kg/core/cash";
import { formatTime } from "@kg/core/dates";
import { orderPlace } from "@kg/qr/order-place";
import { nextStatus, PAID_VIA_LABEL, PAYMENT_LABEL, PAYMENT_METHODS, type PaymentMethod, STATUS_LABEL } from "@kg/qr/order-status";
import type { OrderPart, OrderView } from "@kg/qr/orders";
import { useOpenTickets } from "./kitchen-tools";
import { WaitTime } from "./wait-time";

export type CardCaps = { prepares: boolean; handsOver: boolean; takesPayments: boolean; manages: boolean };

const STATUS_TONE: Record<OrderView["status"], string> = {
  placed: "border-primary/50",
  accepted: "border-primary/30",
  preparing: "border-warning/60",
  ready: "border-green-600/60",
  served: "",
  cancelled: "opacity-70",
};

const KITCHEN_LABEL: Record<string, string> = { accepted: "Accept", preparing: "Start preparing", ready: "Ready" };

/**
 * One QR order with the buttons the person's role allows here, or one section's part of it
 * (`partNo`). A whole order made by several sections shows each part, with its own buttons when
 * the sections work separately.
 */
export function QrOrderCard({
  order: o,
  partNo = null,
  caps,
  sections,
  kitchen = false,
}: {
  order: OrderView;
  partNo?: number | null;
  caps: CardCaps;
  sections: Record<string, string>;
  kitchen?: boolean;
}) {
  const [dialog, setDialog] = useState<"pay" | "handover" | "cancel" | null>(null);
  const openTickets = useOpenTickets();
  const place = orderPlace(o);
  const several = o.parts.length > 1;
  const byPart = several && o.workflow !== "single";
  const shown = partNo === null ? o.parts : o.parts.filter((p) => p.partNo === partNo);
  const others = o.parts.filter((p) => !shown.includes(p));
  const status = byPart && partNo !== null ? (shown[0]?.status ?? o.status) : o.status;
  const sectionName = (p: OrderPart) => (p.sectionId ? (sections[p.sectionId] ?? "Another section") : "No section");
  // A part on its own card is handed over only when sections deliver separately.
  const handsPart = byPart && o.workflow === "separate";
  const canHandOver = !kitchen && handsPart === (partNo !== null) && status === "ready" && (caps.handsOver || caps.manages) && (o.paid || caps.takesPayments || caps.manages);
  const canPay = !o.paid && o.status !== "cancelled" && o.status !== "served" && caps.takesPayments;
  const canCancel = caps.manages && partNo === null && o.status !== "served" && o.status !== "cancelled";
  const waiting = kitchen && (status === "placed" || status === "accepted" || status === "preparing");
  return (
    <li className={cn("rounded-2xl border-2 bg-card p-3", STATUS_TONE[status])} data-testid={`qr-order-${o.number}${partNo === null ? "" : `-part-${partNo}`}`}>
      <div className="flex flex-wrap items-start gap-2">
        <p className="text-2xl font-bold tabular-nums">#{o.number}</p>
        <div className="min-w-0 flex-1">
          <p className={cn("font-medium", kitchen && "text-lg leading-tight")}>{place.where}</p>
          <p className="text-xs text-muted-foreground">
            {[place.when, o.showTitle, o.guestName, o.guestPhone, `ordered ${formatTime(o.createdAt)}`].filter(Boolean).join(" · ")}
          </p>
        </div>
        <div className="flex flex-col items-end gap-1">
          <Badge variant={status === "cancelled" ? "destructive" : status === "ready" ? "default" : "secondary"}>{STATUS_LABEL[status]}</Badge>
          <Badge variant={o.paid ? "outline" : "destructive"}>{o.paid ? `Paid · ${PAID_VIA_LABEL[o.paymentMethod ?? "cash"]}` : "Not paid"}</Badge>
          {/* An interval order isn't late while the film runs. */}
          {waiting && o.delivery !== "interval" && <WaitTime since={o.createdAt} />}
        </div>
      </div>
      {shown.map((p) => (
        <div key={p.partNo} className={cn("mt-2", several && partNo === null && "rounded-xl border p-2")}>
          {(several || (kitchen && p.sectionId !== null)) && (
            <p className="flex items-center justify-between gap-2 text-xs font-medium text-muted-foreground">
              <span>{sectionName(p)}</span>
              {byPart && partNo === null && <span>{STATUS_LABEL[p.status]}</span>}
            </p>
          )}
          <Lines order={o} partNo={p.partNo} prices={!kitchen} />
          {byPart && partNo === null && !kitchen && <PartSteps order={o} part={p} caps={caps} />}
        </div>
      ))}
      {others.length > 0 && (
        <p className="mt-2 text-xs text-muted-foreground">
          Also from {others.map((p) => `${sectionName(p)}${byPart ? ` (${STATUS_LABEL[p.status].toLowerCase()})` : ""}`).join(", ")}
        </p>
      )}
      {o.notes && <p className="mt-1 rounded-lg bg-warning/10 px-2 py-1 text-xs">Note: {o.notes}</p>}
      {!kitchen && <p className="mt-1 text-right text-sm font-semibold tabular-nums">Total {formatRupees(o.subtotalPaise)}</p>}
      {o.cancelReason && <p className="mt-1 text-xs text-destructive">Cancelled: {o.cancelReason}</p>}
      {(o.paidByName || o.handedOverByName) && (
        <p className="mt-1 text-xs text-muted-foreground">
          {[o.paidByName && `Payment taken by ${o.paidByName}`, o.handedOverByName && `Handed over by ${o.handedOverByName}`].filter(Boolean).join(" · ")}
        </p>
      )}
      <div className="mt-3 flex flex-wrap gap-2 border-t pt-3 empty:hidden">
        {(!byPart || partNo !== null) && <Steps order={o} partNo={byPart ? partNo : null} status={status} caps={caps} />}
        {openTickets && (
          <Button size="lg" variant="outline" onClick={() => openTickets(o.id, partNo)} data-testid={`qr-order-${o.number}-ticket`}>
            <Printer /> Ticket
          </Button>
        )}
        {canPay && !kitchen && (
          <Button size="lg" variant="outline" onClick={() => setDialog("pay")} data-testid={`qr-order-${o.number}-pay`}>
            <Wallet /> Take payment
          </Button>
        )}
        {canHandOver && (
          <Button size="lg" onClick={() => setDialog("handover")} data-testid={`qr-order-${o.number}-handover`}>
            <HandPlatter /> Hand over
          </Button>
        )}
        {canCancel && !kitchen && (
          <Button size="lg" variant="ghost" className="ml-auto text-destructive" onClick={() => setDialog("cancel")} data-testid={`qr-order-${o.number}-cancel`}>
            <Ban /> Cancel
          </Button>
        )}
      </div>
      <Dialog open={dialog !== null} onOpenChange={(open) => !open && setDialog(null)}>
        <DialogContent className="sm:max-w-sm">
          {dialog === "pay" && <PayForm order={o} onClose={() => setDialog(null)} />}
          {dialog === "handover" && <HandOverForm order={o} partNo={handsPart ? partNo : null} onClose={() => setDialog(null)} />}
          {dialog === "cancel" && <CancelForm order={o} onClose={() => setDialog(null)} />}
        </DialogContent>
      </Dialog>
    </li>
  );
}

/** The items of one part. */
function Lines({ order: o, partNo, prices }: { order: OrderView; partNo: number; prices: boolean }) {
  return (
    <ul className="space-y-0.5 text-sm">
      {o.items
        .filter((i) => i.partNo === partNo)
        .map((i) => (
          <li key={i.id} className={cn("flex gap-2", !prices && "text-base")}>
            <span className="w-8 shrink-0 text-right font-semibold tabular-nums">{i.quantity}×</span>
            <span className="min-w-0 flex-1">
              {i.name}
              {i.notes && <span className="block text-xs text-warning">“{i.notes}”</span>}
            </span>
            {prices && <span className="tabular-nums text-muted-foreground">{formatRupees(i.pricePaise * i.quantity)}</span>}
          </li>
        ))}
    </ul>
  );
}

/** The kitchen steps of an order (`partNo` null) or of one part: accept, start, ready. */
function Steps({ order: o, partNo, status, caps, small = false }: { order: OrderView; partNo: number | null; status: OrderView["status"]; caps: CardCaps; small?: boolean }) {
  const move = useAction(moveQrOrder);
  const next = nextStatus(status);
  if ((!caps.prepares && !caps.manages) || next === null || next === "served") return null;
  const id = `qr-order-${o.number}-${partNo === null ? "" : `part-${partNo}-`}${next}`;
  return (
    <>
      <Button size={small ? "sm" : "lg"} disabled={move.pending} onClick={() => move.run({ id: o.id, to: next, partNo })} data-testid={id}>
        {next === "ready" ? <Check /> : <ChefHat />} {KITCHEN_LABEL[next]}
      </Button>
      {status === "placed" && (
        <Button size={small ? "sm" : "lg"} variant="outline" disabled={move.pending} onClick={() => move.run({ id: o.id, to: "preparing", partNo })}>
          Start preparing
        </Button>
      )}
    </>
  );
}

/** On a whole order: the buttons of one section's part. */
function PartSteps({ order: o, part, caps }: { order: OrderView; part: OrderPart; caps: CardCaps }) {
  const [handing, setHanding] = useState(false);
  const canHand = o.workflow === "separate" && part.status === "ready" && (caps.handsOver || caps.manages) && (o.paid || caps.takesPayments || caps.manages);
  return (
    <div className="mt-2 flex flex-wrap gap-2 empty:hidden">
      <Steps order={o} partNo={part.partNo} status={part.status} caps={caps} small />
      {canHand && (
        <Button size="sm" onClick={() => setHanding(true)} data-testid={`qr-order-${o.number}-part-${part.partNo}-handover`}>
          <HandPlatter /> Hand over
        </Button>
      )}
      <Dialog open={handing} onOpenChange={setHanding}>
        <DialogContent className="sm:max-w-sm">{handing && <HandOverForm order={o} partNo={part.partNo} onClose={() => setHanding(false)} />}</DialogContent>
      </Dialog>
    </div>
  );
}

function MethodPicker({ value, onChange }: { value: PaymentMethod | null; onChange: (m: PaymentMethod) => void }) {
  return (
    <div role="radiogroup" aria-label="How the guest paid" className="grid grid-cols-3 gap-2">
      {PAYMENT_METHODS.map((m) => (
        <button
          key={m}
          type="button"
          role="radio"
          aria-checked={value === m}
          onClick={() => onChange(m)}
          className={cn("h-12 rounded-xl border text-sm font-medium", value === m ? "border-primary bg-primary/10 text-primary" : "hover:bg-muted")}
          data-testid={`qr-pay-${m}`}
        >
          {PAYMENT_LABEL[m]}
        </button>
      ))}
    </div>
  );
}

function PayForm({ order: o, onClose }: { order: OrderView; onClose: () => void }) {
  const [method, setMethod] = useState<PaymentMethod | null>(null);
  const pay = useAction(payQrOrder);
  return (
    <form
      className="grid gap-4"
      onSubmit={async (e) => {
        e.preventDefault();
        if (method && (await pay.run({ id: o.id, method }))) onClose();
      }}
    >
      <DialogHeader>
        <DialogTitle>Take payment for #{o.number}</DialogTitle>
        <DialogDescription>
          {formatRupees(o.subtotalPaise)} from {o.guestName}.
        </DialogDescription>
      </DialogHeader>
      <MethodPicker value={method} onChange={setMethod} />
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          Back
        </Button>
        <Button type="submit" disabled={!method || pay.pending} data-testid="qr-pay-save">
          Mark paid
        </Button>
      </DialogFooter>
    </form>
  );
}

function HandOverForm({ order: o, partNo, onClose }: { order: OrderView; partNo: number | null; onClose: () => void }) {
  const [method, setMethod] = useState<PaymentMethod | null>(null);
  const hand = useAction(handOverQrOrder);
  return (
    <form
      className="grid gap-4"
      onSubmit={async (e) => {
        e.preventDefault();
        if (await hand.run({ id: o.id, partNo, method: o.paid ? null : method })) onClose();
      }}
    >
      <DialogHeader>
        <DialogTitle>Hand over #{o.number}</DialogTitle>
        <DialogDescription>
          {orderPlace(o).where} · {o.guestName}. {partNo !== null && "Your section's part of the order. "}
          {o.paid ? "Already paid." : `Not paid yet: take ${formatRupees(o.subtotalPaise)}${partNo === null ? "" : " for the whole order"} and pick how they paid.`}
        </DialogDescription>
      </DialogHeader>
      {!o.paid && <MethodPicker value={method} onChange={setMethod} />}
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          Back
        </Button>
        <Button type="submit" disabled={(!o.paid && !method) || hand.pending} data-testid="qr-handover-save">
          Handed over
        </Button>
      </DialogFooter>
    </form>
  );
}

function CancelForm({ order: o, onClose }: { order: OrderView; onClose: () => void }) {
  const [reason, setReason] = useState("");
  const cancel = useAction(cancelQrOrder);
  return (
    <form
      className="grid gap-4"
      onSubmit={async (e) => {
        e.preventDefault();
        if (await cancel.run({ id: o.id, reason })) onClose();
      }}
    >
      <DialogHeader>
        <DialogTitle>Cancel #{o.number}?</DialogTitle>
        <DialogDescription>{o.paid ? "It is paid: give the guest their money back." : "The guest's tracker will show it as cancelled."}</DialogDescription>
      </DialogHeader>
      <Field label="Reason" error={cancel.fieldErrors.reason}>
        <Textarea value={reason} maxLength={200} rows={2} onChange={(e) => setReason(e.target.value)} placeholder="Guest left before the interval" data-testid="qr-cancel-reason" />
      </Field>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          Back
        </Button>
        <Button type="submit" variant="destructive" disabled={cancel.pending} data-testid="qr-cancel-save">
          Cancel order
        </Button>
      </DialogFooter>
    </form>
  );
}
