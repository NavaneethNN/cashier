/** Small readings of a QR order that both Orders screens show. Pure. */
import type { OrderEvent, OrderView } from "@kg/qr/orders";

/** What a section is told instead of the guest's note, which may name them or their seat. */
export const noteFor = (o: Pick<OrderView, "notes" | "serveSectionName">) =>
  o.notes ? `The guest left a note. Ask ${o.serveSectionName ?? "the section that delivers it"}.` : null;

/** An order as the staff Orders screen gets it: without what only the office's page shows. */
export const forFloor = (o: OrderView): OrderView => ({ ...o, guestPhone: null, razorpayPaymentId: null });

/** An order as a section making items for another one sees it: those items, for that section, without the guest. */
export function asRequest(o: OrderView, makes: readonly number[]): OrderView {
  return {
    ...o,
    guestName: "",
    guestPhone: null,
    seat: null,
    screenName: "",
    subtotalPaise: 0,
    discountPaise: 0,
    paid: false,
    paidAt: null,
    paidByName: null,
    paymentMethod: null,
    refund: null,
    razorpayPaymentId: null,
    cancelReason: null,
    notes: noteFor(o),
    items: o.items.filter((i) => makes.includes(i.partNo)).map((i) => ({ ...i, pricePaise: 0 })),
    parts: o.parts.filter((p) => makes.includes(p.partNo)),
    events: o.events.filter((e) => e.to !== "placed"),
  };
}

/** The large line of a card and the small one above it: "F12" under "Screen 3 · Seat". */
export function destination(o: OrderView): { label: string; big: string } {
  // No guest: a request from the section that delivers it.
  if (o.guestName === "") return { label: "From", big: o.serveSectionName ?? "Another section" };
  if (o.delivery === "collect") return { label: `${o.screenName} · Collect at`, big: o.serveSectionName ? `${o.serveSectionName} counter` : "Counter" };
  return { label: `${o.screenName} · Seat`, big: o.seat ?? "-" };
}

const started = (e: OrderEvent) => e.to === "preparing" || e.to === "accepted";

/** Who accepted an order, or these parts of it, and when. */
export function acceptedOf(o: OrderView, partNos?: readonly number[]): OrderEvent | null {
  const own =
    partNos && partNos.length > 0 && partNos.length < o.parts.length
      ? o.events.find((e) => started(e) && e.partNo !== null && partNos.includes(e.partNo))
      : undefined;
  return own ?? o.events.find(started) ?? null;
}

export type TimelineEntry = {
  at: Date;
  kind: "placed" | "accepted" | "done" | "delivered" | "cancelled";
  title: string;
  by: string | null;
  note: string | null;
};

/** What happened to an order, oldest first, with who did it. */
export function timeline(o: OrderView, sections: Record<string, string>): TimelineEntry[] {
  // A section's step that also moves the whole order is stored twice, at the same moment: show it once.
  const partAt = new Set(o.events.filter((e) => e.partNo !== null).map((e) => new Date(e.at).getTime()));
  const list = o.events
    .filter((e) => e.partNo !== null || !partAt.has(new Date(e.at).getTime()))
    .map((e): TimelineEntry => {
      const part = e.partNo === null ? undefined : o.parts.find((p) => p.partNo === e.partNo);
      const of = part ? `${(part.sectionId && sections[part.sectionId]) || "Section"}: ` : "";
      const base = { at: e.at, by: e.by, note: e.note };
      if (e.to === "placed") return { ...base, kind: "placed", title: "Order placed", by: o.guestName };
      if (started(e)) return { ...base, kind: "accepted", title: `${of}Accepted, preparing` };
      if (e.to === "ready" && e.note) return { ...base, kind: "done", title: `${e.note}, order ready`, note: null };
      if (e.to === "ready") return { ...base, kind: "done", title: o.delivery === "collect" && !of ? "Ready to collect" : `${of}Ready` };
      if (e.to === "served") return { ...base, kind: "delivered", title: `${of}${o.delivery === "collect" ? "Collected" : "Delivered"}` };
      return { ...base, kind: "cancelled", title: `${of}Cancelled` };
    });
  return list.sort((a, b) => new Date(a.at).getTime() - new Date(b.at).getTime());
}
