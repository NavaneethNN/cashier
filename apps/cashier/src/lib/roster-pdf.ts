import "server-only";
import { PDFDocument, type PDFFont, type PDFPage, rgb, StandardFonts } from "pdf-lib";
import type { RosterRange } from "@/lib/data/roster";
import { longDate } from "@/lib/allocation-pdf";
import { dayHeading, displayName, planGroups, sharedNames } from "@/lib/roster";
import { shiftHours, WEEK_OFF } from "@/lib/shifts";

/*
 * The duty roster for a range of dates, as a printable table everyone can read:
 *   KG CINEMAS · DUTY ROSTER / 15 Dec 2026 – 21 Dec 2026 / shift hours
 *   Staff | Staff ID | Mon 15 Dec | Tue 16 Dec | …   (up to 7 days per page)
 *   LOBBY ─ name rows, each cell "Lobby / Morning" in the section's colour, WEEK OFF in red
 *   Working per day at the bottom.
 * A4 landscape, built-in Helvetica (no font files to ship). Longer ranges continue on
 * further pages, a week at a time; long staff lists continue with the header repeated.
 */

const W = 841.89;
const H = 595.28;
const MX = 28;
const TOP = H - 28;
const BOTTOM = 34;
const DAYS_PER_PAGE = 7;
const ROW_H = 24;
const GROUP_H = 16;
const HEAD_H = 30;

const hex = (h: string) => rgb(parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255);
const INK = hex("#1F2933");
const MUTED = hex("#5F6B7A");
const LINE = hex("#C9D1DA");
const HEAD = hex("#263238");
const WHITE = hex("#FFFFFF");
const ZEBRA = hex("#F7F9FB");
const OFF = { fill: hex("#FDE2E1"), ink: hex("#B42318") };
const UNSET = { fill: hex("#FFF4D6"), ink: hex("#9A6700") };
const TONES: Record<string, { fill: string; band: string; ink: string }> = {
  lobby: { fill: "#E0F2FE", band: "#BAE6FD", ink: "#075985" },
  lounge: { fill: "#EDE9FE", band: "#DDD6FE", ink: "#5B21B6" },
  gold: { fill: "#FEF3C7", band: "#FDE68A", ink: "#92400E" },
  kitchen: { fill: "#D1FAE5", band: "#A7F3D0", ink: "#065F46" },
  "box-office": { fill: "#FAE8FF", band: "#F5D0FE", ink: "#86198F" },
};
const GREY_TONE = { fill: "#F1F5F9", band: "#E2E8F0", ink: "#334155" };
const tone = (slug: string | undefined) => {
  const t = (slug && TONES[slug]) || GREY_TONE;
  return { fill: hex(t.fill), band: hex(t.band), ink: hex(t.ink) };
};

/** Standard fonts only cover Latin-1 (WinAnsi): anything else becomes "?". */
function safe(font: PDFFont, text: string): string {
  let out = "";
  for (const ch of text) {
    try {
      font.encodeText(ch);
      out += ch;
    } catch {
      out += "?";
    }
  }
  return out;
}

/** Shortens text with "…"-like dots to fit a width. */
function fit(font: PDFFont, text: string, size: number, width: number): string {
  let t = safe(font, text);
  if (font.widthOfTextAtSize(t, size) <= width) return t;
  while (t.length > 1 && font.widthOfTextAtSize(`${t}.`, size) > width) t = t.slice(0, -1);
  return `${t.trimEnd()}.`;
}

const chunk = <T>(list: T[], n: number) => Array.from({ length: Math.ceil(list.length / n) }, (_, i) => list.slice(i * n, i * n + n));

export async function renderRosterPdf(range: RosterRange, opts: { title?: string; printedAt: string }): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`Duty Roster ${range.dates[0]} to ${range.dates.at(-1)}`);
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const sectionById = new Map(range.sections.map((s) => [s.id, s]));
  const shiftById = new Map(range.shifts.map((s) => [s.id, s]));
  const shared = sharedNames(range.staff);
  const groups = planGroups(
    range.staff,
    range.sections.map((s) => s.id),
    range.cells,
  );
  const first = range.dates[0];
  const last = range.dates.at(-1)!;
  const rangeText = first === last ? longDate(first) : `${longDate(first)}  to  ${longDate(last)}`;
  const legend = range.shifts
    .filter((s) => s.isActive)
    .map((s) => `${s.name}: ${shiftHours(s)}`)
    .join("     ");

  const text = (page: PDFPage, t: string, x: number, y: number, size: number, font = regular, color = INK) =>
    page.drawText(safe(font, t), { x, y, size, font, color });
  const centered = (page: PDFPage, t: string, x: number, w: number, y: number, size: number, font = regular, color = INK) => {
    const s = fit(font, t, size, w - 4);
    page.drawText(s, { x: x + (w - font.widthOfTextAtSize(s, size)) / 2, y, size, font, color });
  };

  const nameW = 150;
  const idW = 46;
  const blocks = chunk(
    range.dates.map((d, i) => ({ d, i })),
    DAYS_PER_PAGE,
  );
  const pages: PDFPage[] = [];

  for (const block of blocks) {
    const dayW = (W - 2 * MX - nameW - idW) / block.length;
    const rows: ({ kind: "group"; sectionId: string | null; count: number } | { kind: "person"; person: RosterRange["staff"][number]; zebra: boolean })[] = [];
    for (const g of groups) {
      rows.push({ kind: "group", sectionId: g.sectionId, count: g.people.length });
      g.people.forEach((person, i) => rows.push({ kind: "person", person, zebra: i % 2 === 1 }));
    }

    let page!: PDFPage;
    let y = 0;
    const newPage = () => {
      page = pdf.addPage([W, H]);
      pages.push(page);
      // Title.
      text(page, "KG CINEMAS", MX, TOP - 2, 9, bold, MUTED);
      text(page, opts.title ?? "DUTY ROSTER", MX, TOP - 22, 18, bold, INK);
      const r = safe(bold, rangeText);
      page.drawText(r, { x: W - MX - bold.widthOfTextAtSize(r, 11), y: TOP - 20, size: 11, font: bold, color: INK });
      if (legend) text(page, fit(regular, `Shifts  ${legend}`, 8.5, W - 2 * MX), MX, TOP - 38, 8.5, regular, MUTED);
      // Column heads.
      const top = TOP - 48;
      page.drawRectangle({ x: MX, y: top - HEAD_H, width: W - 2 * MX, height: HEAD_H, color: HEAD });
      text(page, "Staff", MX + 6, top - HEAD_H / 2 - 3.5, 10, bold, WHITE);
      centered(page, "ID", MX + nameW, idW, top - HEAD_H / 2 - 3.5, 10, bold, WHITE);
      block.forEach(({ d }, i) => {
        const x = MX + nameW + idW + i * dayW;
        const h = dayHeading(d);
        centered(page, h.weekday.toUpperCase(), x, dayW, top - 12, 8, bold, WHITE);
        centered(page, h.day, x, dayW, top - 24, 10, bold, WHITE);
        page.drawLine({ start: { x, y: top }, end: { x, y: top - HEAD_H }, thickness: 0.5, color: hex("#455A64") });
      });
      y = top - HEAD_H;
    };
    newPage();

    for (const row of rows) {
      const h = row.kind === "group" ? GROUP_H : ROW_H;
      if (y - h < BOTTOM + ROW_H) newPage();
      if (row.kind === "group") {
        const s = row.sectionId ? sectionById.get(row.sectionId) : undefined;
        const t = tone(s?.slug);
        page.drawRectangle({ x: MX, y: y - h, width: W - 2 * MX, height: h, color: t.band });
        text(page, `${(s?.name ?? "No section").toUpperCase()}  (${row.count})`, MX + 6, y - h + 4.5, 8.5, bold, t.ink);
        y -= h;
        continue;
      }
      const p = row.person;
      if (row.zebra) page.drawRectangle({ x: MX, y: y - h, width: nameW + idW, height: h, color: ZEBRA });
      const nm = `${displayName(p, shared)}${p.role === "TL" ? "  (TL)" : ""}`;
      text(page, fit(regular, nm, 9.5, nameW - 10), MX + 6, y - h / 2 - 3.3, 9.5, p.role === "TL" ? bold : regular);
      centered(page, p.code, MX + nameW, idW, y - h / 2 - 3.3, 9, regular, MUTED);
      block.forEach(({ i }, col) => {
        const x = MX + nameW + idW + col * dayW;
        const c = range.cells[p.id][i];
        const pad = 1.5;
        const box = { x: x + pad, y: y - h + pad, width: dayW - 2 * pad, height: h - 2 * pad };
        if (c.shift === WEEK_OFF) {
          page.drawRectangle({ ...box, color: OFF.fill });
          centered(page, "WEEK OFF", x, dayW, y - h / 2 - 3, 8.5, bold, OFF.ink);
        } else if (!c.section && !c.shift) {
          centered(page, "-", x, dayW, y - h / 2 - 3, 9, regular, LINE);
        } else {
          const s = c.section ? sectionById.get(c.section) : undefined;
          const t = s ? tone(s.slug) : { fill: UNSET.fill, ink: UNSET.ink };
          page.drawRectangle({ ...box, color: t.fill });
          centered(page, s ? s.name : "? section", x, dayW, y - 10.5, 8.5, bold, t.ink);
          centered(page, c.shift ? (shiftById.get(c.shift)?.name ?? "?") : "? shift", x, dayW, y - 20, 7.5, regular, c.shift ? INK : UNSET.ink);
        }
      });
      page.drawLine({ start: { x: MX, y: y - h }, end: { x: W - MX, y: y - h }, thickness: 0.4, color: LINE });
      y -= h;
    }

    // Working per day.
    if (y - ROW_H < BOTTOM) newPage();
    page.drawRectangle({ x: MX, y: y - 18, width: W - 2 * MX, height: 18, color: hex("#ECEFF1") });
    text(page, "Working", MX + 6, y - 12.5, 9, bold);
    block.forEach(({ i }, col) => {
      const x = MX + nameW + idW + col * dayW;
      let n = 0;
      let off = 0;
      for (const p of range.staff) {
        const c = range.cells[p.id][i];
        if (c.shift === WEEK_OFF) off++;
        else if (c.section && c.shift) n++;
      }
      centered(page, `${n} working · ${off} off`, x, dayW, y - 12.5, 8, bold);
    });
  }

  // Footer on every page.
  pages.forEach((page, i) => {
    const f = `Printed ${opts.printedAt}   ·   Page ${i + 1} of ${pages.length}`;
    page.drawText(safe(regular, f), { x: W - MX - regular.widthOfTextAtSize(f, 8), y: 16, size: 8, font: regular, color: MUTED });
    page.drawText("Each person works in one section on a day. Kitchen staff stay in the Kitchen.", { x: MX, y: 16, size: 8, font: regular, color: MUTED });
  });
  return pdf.save();
}
