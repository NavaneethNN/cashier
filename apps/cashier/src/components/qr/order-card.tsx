"use client";

import { useEffect, useState } from "react";
import { Ban, Check, CircleCheckBig, Hourglass, PackageCheck, Printer } from "lucide-react";
import { cn } from "cn";
import { acceptQrOrder, deliverQrOrder, finishQrOrder, pickUpQrOrder } from "@/actions/qr-orders";
import { useAction } from "@/hooks/use-action";
import { acceptedOf, destination } from "@/lib/qr/order-view";
import { formatRupees } from "@kg/core/cash";
import { formatTime } from "@kg/core/dates";
import { orderPlace } from "@kg/qr/order-place";
import type { QrCapabilities } from "@kg/qr/order-status";
import type { OrderView } from "@kg/qr/orders";
import { type OrderCard, requestedParts } from "@kg/qr/routing";
import { CancelDialog } from "./order-dialogs";
import { RequestChip } from "./request-chip";
import { useTickets } from "./ticket-tools";
import { WaitTime } from "./wait-time";

const BIG =
  "flex min-h-16 flex-1 items-center justify-center gap-3 rounded-lg px-4 text-xl font-bold text-white shadow-sm transition active:scale-[0.99] disabled:opacity-60 [&_svg]:size-7 [&_svg]:shrink-0";
const BLUE = "bg-primary hover:bg-primary/90";
const GREEN = "bg-emerald-600 hover:bg-emerald-700";
const SIDE =
  "flex min-h-16 w-20 flex-col items-center justify-center rounded-lg border-2 bg-card text-sm font-semibold text-muted-foreground hover:bg-muted [&_svg]:size-6";

const sectionOf = (id: string | null, sections: Record<string, string>) => (id && sections[id]) || "another section";

/**
 * An order on the staff Orders screen, laid out as Srimurugan's cafe terminal: the seat, the
 * items, and one big button for the next step.
 */
export function QrOrderCard({ card, caps, sections }: { card: OrderCard<OrderView>; caps: QrCapabilities; sections: Record<string, string> }) {
  const { order: o, partNo, makes, hands, stage } = card;
  const [cancelling, setCancelling] = useState(false);
  const to = destination(o);
  const when = o.delivery === "interval" ? orderPlace(o).when : null;
  const isNew = stage === "new";
  const several = o.parts.length > 1;
  const shown = partNo === null ? o.parts : o.parts.filter((p) => p.partNo === partNo);
  const others = o.parts.filter((p) => !shown.includes(p));
  const items = o.items.filter((i) => shown.some((p) => p.partNo === i.partNo));
  const count = items.reduce((n, i) => n + i.quantity, 0);
  // On the delivering section's card: items another section makes, with where they stand.
  const requested = hands ? requestedParts(o) : [];
  const isRequest = o.guestName === "";
  const accepted = isNew ? null : acceptedOf(o, makes);
  const printed = shown.filter((p) => makes.includes(p.partNo) && p.printedAt);
  return (
    <li
      className={cn(
        "overflow-hidden rounded-lg border-2 bg-card shadow-sm",
        isNew ? "border-amber-400" : card.step === "pickup" ? "border-emerald-500 ring-2 ring-emerald-500/30" : "border-primary/40",
      )}
      data-testid={`qr-order-${o.number}${partNo === null ? "" : `-part-${partNo}`}`}
    >
      <div className="flex items-start justify-between gap-3 px-4 pt-4">
        <div className="min-w-0">
          <p className="text-sm font-medium text-muted-foreground">{to.label}</p>
          <p className={cn("leading-none font-bold break-words", o.delivery === "collect" || isRequest ? "text-2xl" : "text-3xl sm:text-4xl")}>{to.big}</p>
          {when && <p className="mt-1.5 text-sm font-semibold text-amber-800">{when}</p>}
        </div>
        <div className="shrink-0 text-right">
          <p className="mb-1 text-lg font-bold tabular-nums">#{o.number}</p>
          <WaitTime since={accepted?.at ?? o.createdAt} calm={o.delivery === "interval"} />
        </div>
      </div>

      <ul className="mx-4 mt-4 divide-y rounded-md border">
        {items.map((i) => (
          <li key={i.id} className="flex items-center gap-3 px-3 py-2.5">
            <span className="flex h-9 min-w-9 items-center justify-center rounded-md bg-foreground px-2 text-lg font-bold text-background tabular-nums">
              {i.quantity}
            </span>
            <span className="min-w-0 text-lg leading-tight font-semibold">
              {i.name}
              {requested
                .filter((p) => p.partNo === i.partNo)
                .map((p) => (
                  <RequestChip key={p.partNo} part={p} section={sectionOf(p.sectionId, sections)} className="mt-1" />
                ))}
              {several && partNo === null && requested.length === 0 && i.prepSectionId && (
                <span className="ml-2 rounded bg-muted px-1.5 py-0.5 align-middle text-xs font-semibold whitespace-nowrap text-muted-foreground">
                  {sectionOf(i.prepSectionId, sections)}
                </span>
              )}
              {i.notes && <span className="block text-sm font-medium text-amber-800">“{i.notes}”</span>}
            </span>
          </li>
        ))}
      </ul>

      <div className="mx-4 mt-2 space-y-1 text-sm text-muted-foreground">
        <p>
          {count} {count === 1 ? "item" : "items"}
          {!isRequest && ` · ${o.guestName}`}
          {hands && o.paid && ` · Paid ${formatRupees(o.subtotalPaise - o.discountPaise)}`}
          {accepted?.by && ` · Accepted by ${accepted.by} at ${formatTime(accepted.at)}`}
        </p>
        {others.length > 0 && <p>Also from {others.map((p) => sectionOf(p.sectionId, sections)).join(", ")}</p>}
        {o.notes && <p className="rounded-md bg-amber-50 px-2 py-1 font-medium text-amber-900">Note: {o.notes}</p>}
        {printed.map((p) => (
          <p key={p.partNo} className="flex items-center gap-1.5 font-semibold text-emerald-700">
            <Check className="size-4 shrink-0" aria-hidden /> {several ? `${sectionOf(p.sectionId, sections)} ticket` : "Ticket"} printed{" "}
            {formatTime(p.printedAt!)}
          </p>
        ))}
      </div>

      {(caps.changes || card.step === "wait") && (
        <div className="mt-4 border-t bg-muted/40 p-3">
          <StepButton card={card} caps={caps} sections={sections} />
          {hands && caps.cancels && (
            <div className="mt-2 flex justify-end">
              <button
                type="button"
                onClick={() => setCancelling(true)}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-md px-2 text-sm font-semibold text-red-700 hover:bg-red-50"
                data-testid={`qr-order-${o.number}${partNo === null ? "" : `-part-${partNo}`}-cancel`}
              >
                <Ban className="size-4" /> {partNo === null ? "Cancel order" : "Cancel these items"}
              </button>
            </div>
          )}
        </div>
      )}
      {!caps.changes && card.step !== "wait" && <div className="h-4" />}
      <CancelDialog order={o} partNo={partNo} open={cancelling} onClose={() => setCancelling(false)} />
    </li>
  );
}

/**
 * The card's one big button. Delivering asks once more. `printButton` false leaves out the side
 * button for the order's own ticket (an Interval Mode group prints its orders on its KOTs).
 */
export function StepButton({
  card,
  caps,
  sections,
  printButton = true,
}: {
  card: OrderCard<OrderView>;
  caps: QrCapabilities;
  sections: Record<string, string>;
  printButton?: boolean;
}) {
  const { order: o, partNo, makes, step, stepParts } = card;
  const tickets = useTickets();
  const accept = useAction(acceptQrOrder);
  const finish = useAction(finishQrOrder);
  const deliver = useAction(deliverQrOrder);
  const pickUp = useAction(pickUpQrOrder);
  const [confirming, setConfirming] = useState(false);
  const asking = confirming && step === "deliver";
  // An unanswered question goes back to the button after a few seconds.
  useEffect(() => {
    if (!asking || deliver.pending) return;
    const timer = setTimeout(() => setConfirming(false), 6000);
    return () => clearTimeout(timer);
  }, [asking, deliver.pending]);

  const id = `qr-order-${o.number}${partNo === null ? "" : `-part-${partNo}`}`;
  if (step === "wait") {
    const names = card.waitingOn.map((s) => sectionOf(s, sections)).join(", ");
    return (
      <p
        className="flex min-h-16 items-center justify-center gap-2 rounded-lg border-2 border-dashed bg-card px-3 text-center text-base font-semibold text-muted-foreground"
        data-testid={`${id}-wait`}
      >
        <Hourglass className="size-5 shrink-0" aria-hidden /> {card.hands ? `Waiting for ${names}` : `Delivered by ${names}`}
      </p>
    );
  }
  if (!caps.changes || step === null) return null;
  const print = printButton && tickets && makes.length > 0 && (
    <button
      type="button"
      className={SIDE}
      onClick={() => tickets.open(o.id, makes)}
      aria-label={`Print the ticket of order ${o.number}`}
      data-testid={`${id}-ticket`}
    >
      <Printer aria-hidden /> Print
    </button>
  );
  if (step === "accept") {
    const toPrint = tickets?.toPrint(o.id, makes) ?? [];
    return (
      <div className="flex gap-2">
        <button
          type="button"
          disabled={accept.pending}
          onClick={async () => {
            if (await accept.run({ id: o.id, partNos: stepParts })) await tickets?.printNew(toPrint);
          }}
          className={cn(BIG, BLUE)}
          data-testid={`${id}-accept`}
        >
          <Check aria-hidden /> {accept.pending ? "Accepting…" : toPrint.length > 0 ? "Accept & Print" : "Accept"}
        </button>
        {print}
      </div>
    );
  }
  if (step === "pickup") {
    return (
      <button
        type="button"
        disabled={pickUp.pending}
        onClick={() => pickUp.run({ id: o.id })}
        className={cn(BIG, GREEN, "w-full")}
        data-testid={`${id}-pickup`}
      >
        <PackageCheck aria-hidden />
        <span className="text-left leading-tight">
          {pickUp.pending ? "Saving…" : "Order ready"}
          <span className="block text-sm font-semibold">Tap after picking up from {card.waitingOn.map((s) => sectionOf(s, sections)).join(" and ")}</span>
        </span>
      </button>
    );
  }
  if (step === "done" || step === "call") {
    // With every section on screen, say whose part is finished.
    const whose =
      card.hands && step === "done"
        ? `${[...new Set(o.parts.filter((p) => stepParts.includes(p.partNo)).map((p) => sectionOf(p.sectionId, sections)))].join(", ")} ready`
        : null;
    return (
      <div className="flex gap-2">
        <button
          type="button"
          disabled={finish.pending}
          onClick={() => finish.run({ id: o.id, partNos: stepParts })}
          className={cn(BIG, step === "call" ? GREEN : BLUE)}
          data-testid={`${id}-${step}`}
        >
          <Check aria-hidden /> {finish.pending ? "Saving…" : (whose ?? (step === "call" ? "Ready to collect" : "Ready"))}
        </button>
        {print}
      </div>
    );
  }
  const collect = o.delivery === "collect";
  if (!asking) {
    return (
      <div className="flex gap-2">
        <button type="button" onClick={() => setConfirming(true)} className={cn(BIG, GREEN)} data-testid={`${id}-deliver`}>
          <CircleCheckBig aria-hidden /> {collect ? "Collected" : "Delivered"}
        </button>
        {print}
      </div>
    );
  }
  return (
    <div className="space-y-2" role="group" aria-label={`Confirm order ${o.number}`}>
      <p className="text-center text-base font-semibold">{collect ? `Food given to ${o.guestName}?` : `Food given to seat ${o.seat}?`}</p>
      <div className="flex gap-2">
        <button
          type="button"
          disabled={deliver.pending}
          onClick={async () => {
            if (!(await deliver.run({ id: o.id, partNo }))) setConfirming(false);
          }}
          className={cn(BIG, GREEN, "flex-[2]")}
          data-testid="qr-deliver-yes"
        >
          {deliver.pending ? "Saving…" : collect ? "Yes, collected" : "Yes, delivered"}
        </button>
        <button
          type="button"
          disabled={deliver.pending}
          onClick={() => setConfirming(false)}
          className="min-h-16 flex-1 rounded-lg border-2 bg-card px-4 text-xl font-bold text-muted-foreground hover:bg-muted"
        >
          No
        </button>
      </div>
    </div>
  );
}
