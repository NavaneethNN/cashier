"use client";

import { useState } from "react";
import { Ban, Check, ChefHat, HandPlatter, Wallet } from "lucide-react";
import { cn } from "cn";
import { cancelQrOrder, handOverQrOrder, moveQrOrder, payQrOrder } from "@/actions/qr-orders";
import { Field } from "@/components/field";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { useAction } from "@/hooks/use-action";
import { formatRupees } from "@/lib/cash";
import { formatTime } from "@/lib/dates";
import { orderPlace } from "@/lib/qr/order-place";
import { nextStatus, PAYMENT_LABEL, PAYMENT_METHODS, type PaymentMethod, STATUS_LABEL } from "@/lib/qr/order-status";
import type { OrderView } from "@/lib/qr/orders";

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

/** One QR order with the buttons the person's role allows here. */
export function QrOrderCard({ order: o, caps, sections, kitchen = false }: { order: OrderView; caps: CardCaps; sections: Record<string, string>; kitchen?: boolean }) {
  const move = useAction(moveQrOrder);
  const [dialog, setDialog] = useState<"pay" | "handover" | "cancel" | null>(null);
  const place = orderPlace(o);
  const next = nextStatus(o.status);
  const canKitchen = (caps.prepares || caps.manages) && next !== null && next !== "served";
  const canHandOver = o.status === "ready" && (caps.handsOver || caps.manages) && (o.paid || caps.takesPayments || caps.manages);
  const canPay = !o.paid && o.status !== "cancelled" && o.status !== "served" && caps.takesPayments;
  const canCancel = caps.manages && o.status !== "served" && o.status !== "cancelled";
  return (
    <li className={cn("rounded-2xl border-2 bg-card p-3", STATUS_TONE[o.status])} data-testid={`qr-order-${o.number}`}>
      <div className="flex flex-wrap items-start gap-2">
        <p className="text-2xl font-bold tabular-nums">#{o.number}</p>
        <div className="min-w-0 flex-1">
          <p className="font-medium">{place.where}</p>
          <p className="text-xs text-muted-foreground">
            {place.when ? `${place.when} · ` : ""}
            {o.showTitle} · {o.guestName}
            {o.guestPhone ? ` · ${o.guestPhone}` : ""} · ordered {formatTime(o.createdAt)}
          </p>
        </div>
        <div className="flex flex-col items-end gap-1">
          <Badge variant={o.status === "cancelled" ? "destructive" : o.status === "ready" ? "default" : "secondary"}>{STATUS_LABEL[o.status]}</Badge>
          <Badge variant={o.paid ? "outline" : "destructive"}>{o.paid ? `Paid · ${PAYMENT_LABEL[o.paymentMethod ?? "cash"]}` : "Not paid"}</Badge>
        </div>
      </div>
      <ul className="mt-2 space-y-0.5 text-sm">
        {o.items.map((i) => (
          <li key={i.id} className="flex gap-2">
            <span className="w-8 shrink-0 text-right font-semibold tabular-nums">{i.quantity}×</span>
            <span className="min-w-0 flex-1">
              {i.name}
              {i.notes && <span className="block text-xs text-warning">“{i.notes}”</span>}
              {kitchen && i.prepSectionId && sections[i.prepSectionId] && <span className="text-xs text-muted-foreground"> · {sections[i.prepSectionId]}</span>}
            </span>
            {!kitchen && <span className="tabular-nums text-muted-foreground">{formatRupees(i.pricePaise * i.quantity)}</span>}
          </li>
        ))}
      </ul>
      {o.notes && <p className="mt-1 rounded-lg bg-warning/10 px-2 py-1 text-xs">Note: {o.notes}</p>}
      {!kitchen && (
        <p className="mt-1 text-right text-sm font-semibold tabular-nums">
          Total {formatRupees(o.subtotalPaise)}
        </p>
      )}
      {o.cancelReason && <p className="mt-1 text-xs text-destructive">Cancelled: {o.cancelReason}</p>}
      {(o.paidByName || o.handedOverByName) && (
        <p className="mt-1 text-xs text-muted-foreground">
          {o.paidByName ? `Payment taken by ${o.paidByName}` : ""}
          {o.paidByName && o.handedOverByName ? " · " : ""}
          {o.handedOverByName ? `Handed over by ${o.handedOverByName}` : ""}
        </p>
      )}
      {(canKitchen || canHandOver || canPay || canCancel) && (
        <div className="mt-3 flex flex-wrap gap-2 border-t pt-3">
          {canKitchen && next && (
            <Button size="lg" disabled={move.pending} onClick={() => move.run({ id: o.id, to: next })} data-testid={`qr-order-${o.number}-${next}`}>
              {next === "ready" ? <Check /> : <ChefHat />} {KITCHEN_LABEL[next]}
            </Button>
          )}
          {canKitchen && o.status === "placed" && (
            <Button size="lg" variant="outline" disabled={move.pending} onClick={() => move.run({ id: o.id, to: "preparing" })}>
              Start preparing
            </Button>
          )}
          {canPay && !kitchen && (
            <Button size="lg" variant="outline" onClick={() => setDialog("pay")} data-testid={`qr-order-${o.number}-pay`}>
              <Wallet /> Take payment
            </Button>
          )}
          {canHandOver && !kitchen && (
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
      )}
      <Dialog open={dialog !== null} onOpenChange={(open) => !open && setDialog(null)}>
        <DialogContent className="sm:max-w-sm">
          {dialog === "pay" && <PayForm order={o} onClose={() => setDialog(null)} />}
          {dialog === "handover" && <HandOverForm order={o} onClose={() => setDialog(null)} />}
          {dialog === "cancel" && <CancelForm order={o} onClose={() => setDialog(null)} />}
        </DialogContent>
      </Dialog>
    </li>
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
          {formatRupees(o.subtotalPaise)} from {o.guestName}. Ring the order into Vista as you take the money.
        </DialogDescription>
      </DialogHeader>
      <MethodPicker value={method} onChange={setMethod} />
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          Back
        </Button>
        <Button type="submit" disabled={!method || pay.pending} data-testid="qr-pay-save">
          Paid and rung into Vista
        </Button>
      </DialogFooter>
    </form>
  );
}

function HandOverForm({ order: o, onClose }: { order: OrderView; onClose: () => void }) {
  const [method, setMethod] = useState<PaymentMethod | null>(null);
  const hand = useAction(handOverQrOrder);
  return (
    <form
      className="grid gap-4"
      onSubmit={async (e) => {
        e.preventDefault();
        if (await hand.run({ id: o.id, method: o.paid ? null : method })) onClose();
      }}
    >
      <DialogHeader>
        <DialogTitle>Hand over #{o.number}</DialogTitle>
        <DialogDescription>
          {orderPlace(o).where} · {o.guestName}.{" "}
          {o.paid ? "Already paid." : `Not paid yet: take ${formatRupees(o.subtotalPaise)}, ring it into Vista and pick how they paid.`}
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
        <DialogDescription>{o.paid ? "It is paid: give the guest their money back and cancel it in Vista too." : "The guest's tracker will show it as cancelled."}</DialogDescription>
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
