/**
 * The two KOTs of an Interval Mode or timer mode group, for one section. Pure.
 *
 * - **Staff KOT**: every order of the group in the order it arrived, with its seat (or Collect, or
 *   the section it is made for) and its items, so the counter can hand them out.
 * - **Group KOT**: every item the section makes for the group, added up across orders
 *   ("4 x Paneer sandwich"), with guests' notes under the item. Items the section makes for other
 *   sections count too; items other sections make for its orders don't.
 *
 * Cancelled items are left out of both.
 */
import { formatTime } from "@kg/core/dates";
import type { BatchMode } from "@kg/qr/batches";
import type { OrderView } from "@kg/qr/orders";
import type { OrderCard } from "@kg/qr/routing";
import { PAPER_COLUMNS, type PaperWidth, type TicketLine, toPrinterText, wrapText } from "./ticket";

type Card = OrderCard<OrderView>;

export type KotMeta = { mode: BatchMode; section: string; from: string; to: string };

export type KotItem = {
  quantity: number;
  name: string;
  notes: string | null;
  /** Made by another section (its name): the counter fetches it. */ madeIn: string | null;
};
export type KotOrder = { number: number; target: string; screen: string; time: string; items: KotItem[]; notes: string | null };
export type StaffKot = KotMeta & { kind: "staff"; orders: KotOrder[] };

export type GroupKotItem = { name: string; quantity: number; notes: { text: string; number: number; quantity: number }[] };
export type GroupKot = KotMeta & { kind: "group"; orderCount: number; itemCount: number; items: GroupKotItem[] };

export type Kot = StaffKot | GroupKot;

const cancelled = (o: OrderView, partNo: number) => o.parts.find((p) => p.partNo === partNo)?.status === "cancelled";
const byArrival = (a: Card, b: Card) => new Date(a.order.createdAt).getTime() - new Date(b.order.createdAt).getTime() || a.order.number - b.order.number;

/** The staff KOT: the group's orders in the order they arrived. */
export function staffKot(cards: readonly Card[], meta: KotMeta, sectionNames: Record<string, string>): StaffKot {
  const orders = [...cards].sort(byArrival).flatMap((c): KotOrder[] => {
    const o = c.order;
    const request = o.guestName === "";
    const shown = new Set((c.hands ? o.parts : o.parts.filter((p) => c.makes.includes(p.partNo))).filter((p) => p.status !== "cancelled").map((p) => p.partNo));
    const sectionOf = (partNo: number) => o.parts.find((p) => p.partNo === partNo)?.sectionId ?? null;
    const items = o.items
      .filter((i) => shown.has(i.partNo))
      .map((i): KotItem => {
        const made = c.makes.includes(i.partNo);
        const section = sectionOf(i.partNo);
        return { quantity: i.quantity, name: i.name, notes: i.notes, madeIn: made ? null : (section && sectionNames[section]) || "another section" };
      });
    if (items.length === 0) return [];
    const serving = o.serveSectionName ?? "the counter";
    return [
      {
        number: o.number,
        target: request ? `FOR ${(o.serveSectionName ?? "another section").toUpperCase()}` : o.delivery === "collect" ? "COLLECT" : `SEAT ${o.seat ?? "-"}`,
        screen: request ? "" : o.delivery === "collect" ? `${o.screenName} - collect at ${serving}` : o.screenName,
        time: formatTime(o.createdAt),
        items,
        notes: o.notes,
      },
    ];
  });
  return { kind: "staff", ...meta, orders };
}

/** The group KOT: what the section makes for the group, item by item, added up. Most made first. */
export function groupKot(cards: readonly Card[], meta: KotMeta): GroupKot {
  const items = new Map<string, GroupKotItem>();
  let orderCount = 0;
  for (const c of [...cards].sort(byArrival)) {
    const mine = c.order.items.filter((i) => c.makes.includes(i.partNo) && !cancelled(c.order, i.partNo));
    if (mine.length > 0) orderCount += 1;
    for (const i of mine) {
      const row = items.get(i.name) ?? { name: i.name, quantity: 0, notes: [] };
      row.quantity += i.quantity;
      const note = i.notes?.trim();
      if (note) row.notes.push({ text: note, number: c.order.number, quantity: i.quantity });
      items.set(i.name, row);
    }
  }
  const list = [...items.values()].sort((a, b) => b.quantity - a.quantity || a.name.localeCompare(b.name));
  return { kind: "group", ...meta, orderCount, itemCount: list.reduce((n, i) => n + i.quantity, 0), items: list };
}

const TITLE = { staff: { interval: "INTERVAL KOT", timer: "TIMER KOT" }, group: { interval: "GROUP KOT", timer: "GROUP KOT" } } as const;

/** Lays out a KOT like the order tickets (lib/qr/ticket.ts), for the preview, the print window and receipt printers (`ascii`). */
export function kotLines(k: Kot, paper: PaperWidth, { ascii = true } = {}): TicketLine[] {
  const width = PAPER_COLUMNS[paper];
  const clean = (text: string) => (ascii ? toPrinterText(text) : text).trim();
  const readable = (text: string) => /[\p{L}\p{N}]/u.test(text);
  const center = (text: string, bold = true): TicketLine[] => wrapText(text, width).map((t) => ({ text: t, center: true, bold }));
  const plain = (text: string, indent: number, bold = false): TicketLine[] =>
    wrapText(text, width, indent).map((t) => (bold ? { text: t, bold } : { text: t }));
  const big = (text: string): TicketLine[] => wrapText(text, Math.floor(width / 2)).map((t) => ({ text: t, center: true, bold: true, large: true }));
  const rule: TicketLine = { text: "-".repeat(width) };
  const qty = (n: number) => `${n} x `.padStart(6);

  const lines: TicketLine[] = [{ text: "KG CINEMAS", center: true, bold: true }];
  const section = clean(k.section).toUpperCase();
  if (readable(section)) lines.push(...center(`** ${section} **`));
  lines.push(...big(TITLE[k.kind][k.mode]), ...center(`${clean(k.from)} - ${clean(k.to)}`, false));

  if (k.kind === "staff") {
    lines.push(...center(`${k.orders.length} ${k.orders.length === 1 ? "order" : "orders"}, in the order they came`), rule);
    k.orders.forEach((o, n) => {
      if (n > 0) lines.push({ text: "- ".repeat(Math.floor(width / 2)).trimEnd() });
      lines.push(...plain(`#${o.number}  ${clean(o.target).toUpperCase()}`, 2, true));
      const where = [clean(o.screen), clean(o.time)].filter(readable).join(" - ");
      if (where) lines.push(...plain(where, 2));
      for (const i of o.items) {
        const q = qty(i.quantity);
        lines.push(...plain(`${q}${clean(i.name)}${i.madeIn ? ` [from ${clean(i.madeIn)}]` : ""}`, q.length, true));
        const note = i.notes ? clean(i.notes) : "";
        if (readable(note)) lines.push(...plain(`${" ".repeat(q.length)}(${note})`, q.length));
      }
      const note = o.notes ? clean(o.notes) : "";
      if (readable(note)) lines.push(...plain(`Note: ${note}`, 2, true));
    });
    if (k.orders.length === 0) lines.push(...center("No items", false));
  } else {
    lines.push(...center(`${k.orderCount} ${k.orderCount === 1 ? "order" : "orders"} - ${k.itemCount} ${k.itemCount === 1 ? "item" : "items"}`), rule);
    for (const i of k.items) {
      const q = qty(i.quantity);
      lines.push(...plain(`${q}${clean(i.name)}`, q.length, true));
      for (const n of i.notes) {
        const note = clean(n.text);
        if (readable(note)) lines.push(...plain(`${" ".repeat(q.length)}${n.quantity} with (${note}) #${n.number}`, q.length + 2));
      }
    }
    if (k.items.length === 0) lines.push(...center("No items", false));
  }
  lines.push(rule, { text: "NOT A TAX INVOICE", center: true });
  return lines;
}
