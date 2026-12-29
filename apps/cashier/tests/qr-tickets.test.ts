import { test } from "node:test";
import assert from "node:assert/strict";
import type { OrderView } from "@kg/qr/orders";
import { BROWSER_PRINTER, NOT_HERE, parsePrinterSettings, printerFor, withoutPrinter } from "../src/lib/qr/printer-settings";
import { encodeEscPos, PAPER_COLUMNS, ticketJobs, ticketLines, toPrinterText } from "../src/lib/qr/ticket";

const order = {
  id: "o1",
  number: 12,
  status: "placed",
  workflow: "parts",
  delivery: "seat",
  seat: "F12",
  screenName: "Screen 3",
  serveSectionId: "lobby",
  serveSectionName: "Lobby",
  intervalAt: null,
  guestName: "முருகன்",
  notes: null,
  paid: false,
  createdAt: new Date("2026-12-27T13:30:00Z"),
  items: [
    { id: "1", name: "Popcorn (Large)", quantity: 2, notes: "less salt", partNo: 1 },
    { id: "2", name: "Veg puff", quantity: 1, notes: null, partNo: 2 },
  ],
  parts: [
    { partNo: 1, sectionId: "lobby", status: "placed", printedAt: null },
    { partNo: 2, sectionId: "kitchen", status: "placed", printedAt: null },
  ],
} as unknown as OrderView;
const names = { lobby: "Lobby", kitchen: "Kitchen" };

test("each section gets a ticket with only its items, and knows what else is coming", () => {
  const jobs = ticketJobs([order], null, names);
  assert.deepEqual(
    jobs.map((j) => [j.sectionKey, j.ticket.items.map((i) => i.name), j.ticket.alsoFrom]),
    [
      ["lobby", ["Popcorn (Large)"], ["Kitchen"]],
      ["kitchen", ["Veg puff"], ["Lobby"]],
    ],
  );
  assert.deepEqual(
    ticketJobs([order], "kitchen", names).map((j) => j.partNo),
    [2],
  );
});

test("a ticket fits its paper and prints only what the printer can", () => {
  const ticket = ticketJobs([order], "lobby", names)[0]!.ticket;
  for (const paper of ["58mm", "80mm"] as const) {
    const lines = ticketLines(ticket, paper);
    for (const l of lines) assert.ok(l.text.length <= PAPER_COLUMNS[paper] / (l.large ? 2 : 1), l.text);
    const text = lines.map((l) => l.text).join("\n");
    for (const part of ["** LOBBY **", "#12", "SEAT F12", "Screen 3", "2 x Popcorn (Large)", "(less salt)", "NOT PAID", "Also from: Kitchen"])
      assert.ok(text.includes(part), `${paper}: ${part}`);
    assert.ok(!text.includes("?"), "a name the printer can't print is left out");
  }
  assert.ok(
    ticketLines(ticket, "80mm", { ascii: false }).some((l) => l.text.includes("முருகன்")),
    "the print window can print it",
  );
  const bytes = encodeEscPos([{ text: "₹10 é", bold: true }]);
  assert.deepEqual([...bytes.slice(0, 2)], [0x1b, 0x40]);
  assert.ok(Buffer.from(bytes).includes("Rs.10 e"));
  assert.equal(toPrinterText("Screen 3 · “A”"), 'Screen 3 - "A"');
});

test("printer settings: malformed ones fall back, sections find their printer, a removed one lets go", () => {
  assert.equal(parsePrinterSettings(null).main, BROWSER_PRINTER);
  const s = parsePrinterSettings({
    usb: [{ id: "1208:514:", name: "TVS", paper: "58mm" }, { id: "bad" }],
    main: "1208:514:",
    sections: { lobby: NOT_HERE, kitchen: "gone" },
    autoPrint: true,
  });
  assert.equal(s.usb.length, 1);
  assert.equal(printerFor(s, "kitchen"), "1208:514:");
  assert.equal(printerFor(s, "lobby"), null);
  const without = withoutPrinter(s, "1208:514:");
  assert.equal(without.main, BROWSER_PRINTER);
  assert.equal(without.autoPrint, false, "print windows don't start popping up");
});

test("a ticket for another section names that section, not the guest", () => {
  const ticket = ticketJobs([order], "kitchen", names, true)[0]!.ticket;
  const text = ticketLines(ticket, "58mm", { ascii: false })
    .map((l) => l.text)
    .join("\n");
  for (const part of ["FOR LOBBY", "#12", "1 x Veg puff"]) assert.ok(text.includes(part), part);
  for (const part of ["F12", "முருகன்", "PAID", "Screen 3"]) assert.ok(!text.includes(part), part);
  assert.equal(ticketJobs([order], "lobby", names, true)[0]!.ticket.forSection, null, "its own part keeps the seat");
});
