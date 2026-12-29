"use client";

import { useState } from "react";
import { Banknote, ChevronDown } from "lucide-react";
import { cn } from "cn";
import { giveQrRefund } from "@/actions/qr-orders";
import { useAction } from "@/hooks/use-action";
import { formatRupees } from "@kg/core/cash";
import { formatDate, formatDateTime } from "@kg/core/dates";
import type { RefundView } from "@kg/qr/refunds";
import { Button } from "@kg/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@kg/ui/dialog";
import { Field } from "@kg/ui/field";
import { Input } from "@kg/ui/input";

const WHY: Record<RefundView["kind"], string> = {
  cancelled: "Cancelled after paying",
  late: "Paid, but the payment reached the app too late to make the order",
  double: "Paid twice for one order",
};

const whose = (r: RefundView) => [r.guestName, r.guestPhone, r.screenName, r.seat && `Seat ${r.seat}`].filter(Boolean).join(" · ");
const title = (r: RefundView) => (r.orderNumber === null ? "No order" : `Order #${r.orderNumber}${r.businessDate ? ` of ${formatDate(r.businessDate)}` : ""}`);

/** Cash to give back to guests, and what was given in the last week. The office records each when the guest has it. */
export function RefundsDue({ due, given, canGive }: { due: RefundView[]; given: RefundView[]; canGive: boolean }) {
  const [giving, setGiving] = useState<RefundView | null>(null);
  const [open, setOpen] = useState(false);
  if (due.length === 0 && given.length === 0) return null;
  const total = due.reduce((s, r) => s + r.amountPaise, 0);
  return (
    <section className={cn("rounded-2xl border bg-card", due.length > 0 && "border-amber-400")} data-testid="qr-refunds">
      {due.length > 0 && (
        <>
          <header className="flex items-center gap-3 rounded-t-2xl bg-amber-50 p-4 text-amber-900">
            <Banknote className="size-6 shrink-0" aria-hidden />
            <div className="min-w-0">
              <h2 className="font-semibold">
                Give back {formatRupees(total)} in cash · {due.length} {due.length === 1 ? "payment" : "payments"}
              </h2>
              <p className="text-sm">The app never sends money back. Give the cash, then record it here.</p>
            </div>
          </header>
          <ul className="divide-y">
            {due.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 p-4 text-sm" data-testid="qr-refund-due">
                <div className="min-w-0 flex-1 basis-64">
                  <p className="font-medium">
                    {title(r)} <span className="font-normal text-muted-foreground">· {whose(r)}</span>
                  </p>
                  <p className="text-muted-foreground">
                    {WHY[r.kind]}
                    {r.createdByName && ` by ${r.createdByName}`}, {formatDateTime(r.createdAt)}
                    {r.reason && `. ${r.reason}`}
                  </p>
                  {r.razorpayPaymentId && <p className="font-mono text-xs break-all text-muted-foreground">{r.razorpayPaymentId}</p>}
                </div>
                <p className="text-lg font-bold tabular-nums">{formatRupees(r.amountPaise)}</p>
                {canGive && (
                  <Button size="lg" onClick={() => setGiving(r)} data-testid="qr-refund-give">
                    Cash given
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
      {given.length > 0 && (
        <div className={cn(due.length > 0 && "border-t")}>
          <button
            type="button"
            aria-expanded={open}
            onClick={() => setOpen(!open)}
            className="flex min-h-11 w-full items-center justify-between gap-2 px-4 text-left text-sm font-medium"
            data-testid="qr-refunds-given"
          >
            Given back in the last 7 days ({given.length}) <ChevronDown className={cn("size-4 transition-transform", open && "rotate-180")} aria-hidden />
          </button>
          {open && (
            <ul className="divide-y border-t text-sm">
              {given.map((r) => (
                <li key={r.id} className="flex flex-wrap justify-between gap-x-4 px-4 py-2">
                  <span className="min-w-0">
                    {title(r)} <span className="text-muted-foreground">· {whose(r)}</span>
                    <span className="block text-muted-foreground">
                      Given by {r.givenByName ?? "someone"}, {formatDateTime(r.givenAt)}
                      {r.givenNote && `. ${r.givenNote}`}
                    </span>
                  </span>
                  <span className="font-medium tabular-nums">{formatRupees(r.amountPaise)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      <Dialog open={giving !== null} onOpenChange={(o) => !o && setGiving(null)}>
        <DialogContent className="sm:max-w-sm">{giving && <GiveForm refund={giving} onClose={() => setGiving(null)} />}</DialogContent>
      </Dialog>
    </section>
  );
}

function GiveForm({ refund: r, onClose }: { refund: RefundView; onClose: () => void }) {
  const [note, setNote] = useState("");
  const give = useAction(giveQrRefund);
  return (
    <form
      className="grid gap-4"
      onSubmit={async (e) => {
        e.preventDefault();
        if (await give.run({ id: r.id, note })) onClose();
      }}
    >
      <DialogHeader>
        <DialogTitle>{formatRupees(r.amountPaise)} given in cash?</DialogTitle>
        <DialogDescription>
          {title(r)}
          {whose(r) && ` · ${whose(r)}`}. This is recorded with your name and can&apos;t be undone.
        </DialogDescription>
      </DialogHeader>
      <Field label="Note (optional)" error={give.fieldErrors.note}>
        <Input value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} placeholder="Given at the Lobby counter" data-testid="qr-refund-note" />
      </Field>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          Not yet
        </Button>
        <Button type="submit" disabled={give.pending} data-testid="qr-refund-save">
          Yes, given
        </Button>
      </DialogFooter>
    </form>
  );
}
