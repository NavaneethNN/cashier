/**
 * The kitchen ticket of one section's part of an order, as lines (for the preview and browser
 * printing) and as ESC/POS, the command language of receipt printers (Epson TM, TVS RP and most
 * 58/80 mm thermal printers). Pure. The layout and encoding follow the Srimurugan app
 * (src/lib/escpos.ts), with the order number, screen and payment our counters need.
 */
import { formatTime } from "@kg/core/dates";
import { orderPlace } from "@kg/qr/order-place";
import type { OrderView } from "@kg/qr/orders";
import { mine, requestedParts } from "@kg/qr/routing";
import { noteFor } from "./order-view";

const ESC = 0x1b;
const GS = 0x1d;
const LF = 0x0a;

export type PaperWidth = "58mm" | "80mm";

/** Characters per line in the printer's standard font. */
export const PAPER_COLUMNS: Record<PaperWidth, number> = { "58mm": 32, "80mm": 48 };

export type Ticket = {
  number: number;
  /** Printed large: "SEAT F12" or "COLLECT". */
  target: string;
  /** "Screen 3", or "Screen 3 · Collect at Lobby counter". */
  screen: string;
  /** "At the interval (8:00 pm)". */
  when: string | null;
  time: string;
  guestName: string;
  paid: boolean;
  section: string | null;
  /** Set when it is made for another section, which delivers it: printed instead of the guest and seat. */
  forSection: string | null;
  /** The order's other sections, so whoever brings it knows more is coming. */
  alsoFrom: string[];
  items: { quantity: number; name: string; notes: string | null }[];
  notes: string | null;
};

/** One section's ticket to print: the key its printer is chosen by, and what is printed. */
export type TicketJob = {
  orderId: string;
  partNo: number;
  /** The section id, or "none". */
  sectionKey: string;
  waiting: boolean;
  createdAt: number;
  printed: boolean;
  /** In an Interval Mode or timer mode group: it prints with the group's KOTs, not by itself. */
  batched?: boolean;
  ticket: Ticket;
};

export const NO_SECTION = "none";

/** The tickets of open orders that a section's screen prints (null: every section), oldest order first. */
export function ticketJobs(orders: readonly OrderView[], section: string | null, names: Record<string, string>, hideGuest = false): TicketJob[] {
  const nameOf = (id: string | null) => (id ? (names[id] ?? null) : null);
  return orders.flatMap((o) => {
    const place = orderPlace(o);
    const requested = hideGuest ? requestedParts(o) : [];
    const forSection = nameOf(o.serveSectionId) ?? "another section";
    return o.parts
      .filter((p) => mine(p.sectionId, section))
      .map((p) => ({ p, hidden: requested.includes(p) }))
      .map(({ p, hidden }) => ({
        orderId: o.id,
        partNo: p.partNo,
        sectionKey: p.sectionId ?? NO_SECTION,
        waiting: p.status === "placed" || p.status === "accepted" || p.status === "preparing",
        createdAt: new Date(o.createdAt).getTime(),
        printed: p.printedAt !== null,
        ticket: {
          number: o.number,
          target: hidden ? `FOR ${forSection.toUpperCase()}` : o.delivery === "collect" ? "COLLECT" : `SEAT ${o.seat ?? "-"}`,
          screen: hidden ? "" : o.delivery === "collect" ? place.where : o.screenName,
          when: o.delivery === "interval" ? place.when : null,
          time: formatTime(o.createdAt),
          guestName: hidden ? "" : o.guestName,
          paid: !hidden && o.paid,
          section: nameOf(p.sectionId),
          forSection: hidden ? forSection : null,
          alsoFrom: o.parts.filter((x) => x !== p).map((x) => nameOf(x.sectionId) ?? "Other items"),
          items: o.items.filter((i) => i.partNo === p.partNo).map((i) => ({ quantity: i.quantity, name: i.name, notes: i.notes })),
          notes: hidden ? noteFor(o) : o.notes,
        },
      }));
  });
}

/** One printed line. `large` is double width and height, so it fits half as many characters. */
export type TicketLine = { text: string; center?: boolean; bold?: boolean; large?: boolean };

/**
 * Receipt printers use a single-byte code page, so keep to printable ASCII: accents are dropped,
 * ₹ becomes "Rs.", dots and dashes a hyphen, and any other run of unsupported characters one "?".
 */
export function toPrinterText(text: string) {
  return text
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/₹/g, "Rs.")
    .replace(/[·–—]/g, "-")
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/[\u00a0\u2009\u202f]/g, " ")
    .replace(/[^\x20-\x7e]+/g, "?");
}

/** Wraps at words to `width` columns; further lines are indented, and words longer than a line are split. */
export function wrapText(text: string, width: number, indent = 0): string[] {
  const lead = /^ */.exec(text)![0];
  const room = Math.max(1, width - Math.max(indent, lead.length));
  const words = text
    .split(/\s+/)
    .filter(Boolean)
    .flatMap((word) => (word.length <= room ? [word] : word.match(new RegExp(`.{1,${room}}`, "g"))!));
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const max = lines.length ? width - indent : width - lead.length;
    if (!current) current = word;
    else if (current.length + 1 + word.length <= max) current += ` ${word}`;
    else {
      lines.push(current);
      current = word;
    }
  }
  lines.push(current);
  return lines.map((line, i) => (i ? " ".repeat(indent) : lead) + line);
}

/**
 * Lays out a ticket. With `ascii` (receipt printers) text is reduced to what they can print; a
 * guest name with nothing left (written in Tamil, say) is left out rather than printed as "?".
 */
export function ticketLines(t: Ticket, paper: PaperWidth, { ascii = true } = {}): TicketLine[] {
  const width = PAPER_COLUMNS[paper];
  const clean = (text: string) => (ascii ? toPrinterText(text) : text).trim();
  const plain = (text: string, indent = 2, bold = false): TicketLine[] =>
    wrapText(text, width, indent).map((line) => (bold ? { text: line, bold } : { text: line }));
  const big = (text: string): TicketLine[] => wrapText(text, Math.floor(width / 2)).map((line) => ({ text: line, center: true, bold: true, large: true }));
  const rule: TicketLine = { text: "-".repeat(width) };
  const readable = (text: string) => /[\p{L}\p{N}]/u.test(text);

  const lines: TicketLine[] = [{ text: "KG CINEMAS", center: true, bold: true }];
  const section = t.section ? clean(t.section).toUpperCase() : "";
  if (readable(section)) lines.push(...wrapText(`** ${section} **`, width).map((text): TicketLine => ({ text, center: true, bold: true })));
  lines.push(...big(`#${t.number}`), ...big(clean(t.target).toUpperCase()));
  if (!t.forSection) lines.push(...wrapText(clean(t.screen), width).map((text): TicketLine => ({ text, center: true, bold: true })));
  if (t.when) lines.push(...wrapText(clean(t.when), width).map((text): TicketLine => ({ text, center: true, bold: true })));
  lines.push(rule);
  const guest = clean(t.guestName);
  if (t.forSection) lines.push(...plain(clean(t.time)));
  else lines.push(...plain(`${clean(t.time)}${readable(guest) ? ` - ${guest}` : ""} - ${t.paid ? "PAID" : "NOT PAID"}`));
  const others = t.alsoFrom.map(clean).filter(readable);
  if (others.length && !t.forSection) lines.push(...plain(`Also from: ${others.join(", ")}`, 2, true));
  lines.push(rule);
  for (const i of t.items) {
    const quantity = `${i.quantity} x `.padStart(6);
    lines.push(...plain(`${quantity}${clean(i.name)}`, quantity.length, true));
    const note = i.notes ? clean(i.notes) : "";
    if (readable(note)) lines.push(...plain(`${" ".repeat(quantity.length)}(${note})`, quantity.length));
  }
  const notes = t.notes ? clean(t.notes) : "";
  if (readable(notes)) lines.push(rule, ...plain(`Note: ${notes}`, 2, true));
  lines.push(rule, { text: "NOT A TAX INVOICE", center: true });
  return lines;
}

/** Laid-out lines as ESC/POS: start, print each line in its style, feed and cut. */
export function encodeEscPos(lines: TicketLine[]): Uint8Array {
  const bytes: number[] = [ESC, 0x40];
  for (const { text, center = false, bold = false, large = false } of lines) {
    bytes.push(ESC, 0x61, center ? 1 : 0, ESC, 0x45, bold ? 1 : 0, GS, 0x21, large ? 0x11 : 0x00);
    for (const char of toPrinterText(text)) bytes.push(char.charCodeAt(0));
    bytes.push(LF);
  }
  // Styles off, feed past the cutter and cut (printers without a cutter ignore it).
  bytes.push(ESC, 0x61, 0, ESC, 0x45, 0, GS, 0x21, 0, LF, LF, LF, GS, 0x56, 66, 3);
  return Uint8Array.from(bytes);
}
