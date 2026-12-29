"use client";

import { useState } from "react";
import { cancelQrOrder } from "@/actions/qr-orders";
import { useAction } from "@/hooks/use-action";
import { formatRupees } from "@kg/core/cash";
import { OPEN_STATUSES } from "@kg/qr/order-status";
import type { OrderView } from "@kg/qr/orders";
import { Button } from "@kg/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@kg/ui/dialog";
import { Field } from "@kg/ui/field";
import { Textarea } from "@kg/ui/textarea";

/** Cancelling an order, or one section's part of it (`partNo`), with the reason and the cash the guest must get back. */
export function CancelDialog({ order, partNo, open, onClose }: { order: OrderView; partNo: number | null; open: boolean; onClose: () => void }) {
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-sm">{open && <CancelForm order={order} partNo={partNo} onClose={onClose} />}</DialogContent>
    </Dialog>
  );
}

function CancelForm({ order: o, partNo, onClose }: { order: OrderView; partNo: number | null; onClose: () => void }) {
  const [reason, setReason] = useState("");
  const cancel = useAction(cancelQrOrder);
  const parts = o.parts.filter((p) => OPEN_STATUSES.includes(p.status) && (partNo === null || p.partNo === partNo)).map((p) => p.partNo);
  const paise = o.paid ? o.items.filter((i) => parts.includes(i.partNo)).reduce((sum, i) => sum + i.pricePaise * i.quantity, 0) : 0;
  const some = parts.length < o.parts.length;
  return (
    <form
      className="grid gap-4"
      onSubmit={async (e) => {
        e.preventDefault();
        if (await cancel.run({ id: o.id, partNo, reason })) onClose();
      }}
    >
      <DialogHeader>
        <DialogTitle>
          {some ? "Cancel part of" : "Cancel"} order #{o.number}
          {o.seat ? ` · Seat ${o.seat}` : ""}?
        </DialogTitle>
        <DialogDescription>{some ? "The rest of the order stays as it is. " : ""}The guest will see it on their phone.</DialogDescription>
      </DialogHeader>
      {paise > 0 && (
        <p className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm font-medium text-amber-900" data-testid="qr-cancel-refund">
          The guest already paid. They must get {formatRupees(paise)} back in cash; the app doesn&apos;t send it. The office is told and records when it is
          given.
        </p>
      )}
      <Field label="Reason" error={cancel.fieldErrors.reason}>
        <Textarea
          value={reason}
          maxLength={200}
          rows={2}
          onChange={(e) => setReason(e.target.value)}
          placeholder="Item not available"
          data-testid="qr-cancel-reason"
        />
      </Field>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          Keep the order
        </Button>
        <Button type="submit" variant="destructive" disabled={cancel.pending} data-testid="qr-cancel-save">
          {some ? "Cancel these items" : "Cancel order"}
        </Button>
      </DialogFooter>
    </form>
  );
}
