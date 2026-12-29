import "server-only";
import { PDFDocument, type PDFFont, type PDFPage, rgb, StandardFonts } from "pdf-lib";
import type { AllocationData, SectionRef } from "@/lib/allocation";
import { shiftHours, sortShifts, type WorkShift } from "@/lib/shifts";

/*
 * The daily duty sheet, laid out like the hand-made original:
 *   LOBBY DUTY ALLOCATION / Monday, 7th December 2026 / Beginning & Finishing • Pass • Backup
 *   Shifts: Morning 9 AM – 6 PM: … · Mid …
 *   LOUNGE: Sarvesh, Lavanya   (Gold: BOX OFFICE: …)
 *   LOBBY + the show/slot table (slate, blue, green and orange columns)
 *   BMS & Viben - Jithendira
 * A4 landscape, built-in Helvetica (no font files to ship).
 */

const W = 841.89;
const H = 595.28;
const MARGIN_X = 35;
const BOTTOM = 30;

const hex = (h: string) => rgb(parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255);
const BLACK = hex("#000000");
const GREY = hex("#555555");
const WHITE = hex("#FFFFFF");
const SLATE = hex("#37474F");
const SLATE_TINT = hex("#ECEFF1");
const TONES = [
  { head: hex("#1565C0"), cell: hex("#BBDEFB") },
  { head: hex("#2E7D32"), cell: hex("#C8E6C9") },
  { head: hex("#E65100"), cell: hex("#FFE0B2") },
  { head: hex("#6A1B9A"), cell: hex("#E1BEE7") },
  { head: hex("#00838F"), cell: hex("#B2EBF2") },
  { head: hex("#AD1457"), cell: hex("#F8BBD0") },
];

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** "Monday, 7th December 2026" */
export function longDate(iso: string): string {
  const d = new Date(`${iso}T00:00:00Z`);
  const n = d.getUTCDate();
  const suffix = n % 100 >= 11 && n % 100 <= 13 ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th");
  return `${DAYS[d.getUTCDay()]}, ${n}${suffix} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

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

function wrap(font: PDFFont, text: string, size: number, maxWidth: number): string[] {
  const words = text.split(" ");
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    const tryLine = line ? `${line} ${word}` : word;
    if (font.widthOfTextAtSize(tryLine, size) <= maxWidth || !line) line = tryLine;
    else {
      lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  return lines;
}

type Fonts = { regular: PDFFont; bold: PDFFont };

/** Centred (optionally wrapped) text; returns the new baseline y below it. */
function centered(page: PDFPage, font: PDFFont, text: string, size: number, y: number, color = BLACK, maxWidth = W - 2 * MARGIN_X): number {
  const lines = wrap(font, safe(font, text), size, maxWidth);
  for (const line of lines) {
    page.drawText(line, { x: (W - font.widthOfTextAtSize(line, size)) / 2, y, size, font, color });
    y -= size * 1.25;
  }
  return y;
}

export async function renderAllocationPdf(opts: {
  businessDate: string;
  data: AllocationData;
  sections: SectionRef[];
  names: Map<string, string>;
  /** TLs are marked "(TL)" on the Lounge line. */
  tls?: Set<string>;
  /** Shifts of the people on the sheet (as configured), listed under the title. */
  shifts?: Record<string, WorkShift>;
}): Promise<Uint8Array> {
  const { businessDate, data, sections, names, tls = new Set<string>(), shifts = {} } = opts;
  const doc = await PDFDocument.create();
  const fonts: Fonts = { regular: await doc.embedFont(StandardFonts.Helvetica), bold: await doc.embedFont(StandardFonts.HelveticaBold) };
  const page = doc.addPage([W, H]);

  const sectionName = (id: string | null) => sections.find((s) => s.id === id)?.name ?? "";
  const list = (ids: string[]) =>
    ids
      .map((id) => names.get(id))
      .filter(Boolean)
      .join(", ");
  const gridName = sectionName(data.grid.sectionId) || "Duty";
  const title = `${gridName.toUpperCase()} DUTY ALLOCATION`;
  doc.setTitle(`${title} – ${longDate(businessDate)}`);
  doc.setCreator("KG Cinemas Operations Management");

  // Header (sizes and positions follow the original sheet).
  let y = H - 54;
  y = centered(page, fonts.bold, title, 18, y);
  y = centered(page, fonts.bold, longDate(businessDate), 13, y);
  if (data.grid.roles.length) y = centered(page, fonts.regular, data.grid.roles.map((r) => r.label).join(" • "), 10, y - 1, GREY);
  const onSheet = new Set<string>();
  for (const row of data.grid.rows) for (const ids of Object.values(row.cells)) for (const id of ids ?? []) onSheet.add(id);
  if (data.grid.sectionId) for (const id of data.teams[data.grid.sectionId] ?? []) onSheet.add(id);
  const used = sortShifts([...new Map([...onSheet].flatMap((id) => (shifts[id] ? [[shifts[id].id, shifts[id]] as const] : []))).values()]);
  const shiftLine = used
    .map((sh) => {
      const who = [...onSheet]
        .filter((id) => shifts[id]?.id === sh.id)
        .map((id) => names.get(id))
        .filter(Boolean);
      return who.length ? `${sh.name} (${shiftHours(sh)}): ${who.join(", ")}` : null;
    })
    .filter(Boolean)
    .join("   ·   ");
  if (shiftLine) y = centered(page, fonts.regular, shiftLine, 9, y - 2, GREY);

  // Section teams other than the table's section: "LOUNGE: Sarvesh, Lavanya".
  const teamLines = sections
    .filter((s) => s.id !== data.grid.sectionId && (data.teams[s.id]?.length ?? 0) > 0)
    .map(
      (s) =>
        `${s.name.toUpperCase()}: ${data.teams[s.id]
          .map((id) => names.get(id) && `${names.get(id)}${tls.has(id) ? " (TL)" : ""}`)
          .filter(Boolean)
          .join(", ")}`,
    );
  // Places without counting: "BOX OFFICE: Banu".
  for (const p of data.posts ?? []) if (p.userIds.length) teamLines.unshift(`${p.label.toUpperCase()}: ${list(p.userIds)}`);
  const teamSize = teamLines.length > 2 ? 17 : 24;
  y -= 16;
  for (const line of teamLines) y = centered(page, fonts.bold, line, teamSize, y - (teamSize - 10)) - 4;

  // Table.
  const { roles, rows } = data.grid;
  const footer = [
    ...(data.grid.sectionId && data.teams[data.grid.sectionId]?.length ? [`Also in ${gridName}: ${list(data.teams[data.grid.sectionId])}`] : []),
    ...data.duties.filter((d) => d.userIds.length).map((d) => `${d.label} - ${list(d.userIds)}`),
  ];

  if (rows.length && roles.length) {
    y -= 13;
    // Table starts ~13pt below the heading's baseline.
    y = centered(page, fonts.bold, gridName.toUpperCase(), 24, y) + 30 - 13;

    const tableW = W - 2 * MARGIN_X;
    const labelW = tableW * 0.31;
    const roleW = (tableW - labelW) / roles.length;
    const pad = 10;
    const headH = 28;
    const fontSize = 10.5;
    const lineH = fontSize * 1.3;

    const label = (i: number) => safe(fonts.bold, `${i + 1}. ${rows[i].label}`);
    const cellText = (ids: string[] | null | undefined) => (ids == null ? "—" : ids.length ? safe(fonts.regular, list(ids)) || "" : "");
    const rowLines = rows.map((row, i) => ({
      label: wrap(fonts.bold, label(i), fontSize, labelW - 2 * pad),
      cells: roles.map((role) => wrap(fonts.regular, cellText(row.cells[role.id]), fontSize, roleW - 2 * pad)),
    }));

    // Rows are 38pt like the original, shrinking only when needed to fit the page.
    const footerH = footer.length * 21 + 18;
    const available = y - headH - BOTTOM - footerH;
    const needed = rowLines.map((r) => Math.max(r.label.length, ...r.cells.map((c) => c.length)) * lineH + 14);
    const target = Math.max(20, Math.min(38, available / rows.length));
    const heights = needed.map((n) => Math.max(n, target));

    const top = y;
    const x0 = MARGIN_X;
    // Header row
    page.drawRectangle({ x: x0, y: top - headH, width: labelW, height: headH, color: SLATE });
    const headText = (text: string, x: number, w: number) => {
      const t = safe(fonts.bold, text);
      const size = Math.min(11, (w - 2 * pad) / Math.max(1, fonts.bold.widthOfTextAtSize(t, 1)));
      page.drawText(t, { x: x + (w - fonts.bold.widthOfTextAtSize(t, size)) / 2, y: top - headH / 2 - size * 0.35, size, font: fonts.bold, color: WHITE });
    };
    headText("Show / Slot", x0, labelW);
    roles.forEach((role, i) => {
      const x = x0 + labelW + i * roleW;
      page.drawRectangle({ x, y: top - headH, width: roleW, height: headH, color: TONES[i % TONES.length].head });
      headText(role.label, x, roleW);
    });

    // Body rows
    let rowTop = top - headH;
    rows.forEach((_, r) => {
      const h = heights[r];
      const lines = rowLines[r];
      page.drawRectangle({ x: x0, y: rowTop - h, width: labelW, height: h, color: SLATE_TINT });
      const block = (n: number) => rowTop - (h - n * lineH) / 2 - fontSize * 0.95;
      lines.label.forEach((t, li) =>
        page.drawText(t, { x: x0 + pad, y: block(lines.label.length) - li * lineH, size: fontSize, font: fonts.bold, color: BLACK }),
      );
      roles.forEach((_, c) => {
        const x = x0 + labelW + c * roleW;
        page.drawRectangle({ x, y: rowTop - h, width: roleW, height: h, color: TONES[c % TONES.length].cell });
        const cl = lines.cells[c];
        cl.forEach((t, li) => {
          const font = fonts.regular;
          page.drawText(t, { x: x + (roleW - font.widthOfTextAtSize(t, fontSize)) / 2, y: block(cl.length) - li * lineH, size: fontSize, font, color: BLACK });
        });
      });
      rowTop -= h;
    });

    // White grid lines between cells, slate outline around the table.
    const bottom = rowTop;
    for (let i = 1; i <= roles.length; i++) {
      const x = x0 + labelW + (i - 1) * roleW;
      page.drawLine({ start: { x, y: top }, end: { x, y: bottom }, thickness: 1, color: WHITE });
    }
    let ly = top - headH;
    for (let r = 0; r < rows.length - 1; r++) {
      ly -= heights[r];
      page.drawLine({ start: { x: x0, y: ly }, end: { x: x0 + tableW, y: ly }, thickness: 1, color: WHITE });
    }
    page.drawRectangle({ x: x0, y: bottom, width: tableW, height: top - bottom, borderColor: SLATE, borderWidth: 1.2 });
    y = bottom - 26;
  } else {
    y -= 20;
  }

  // Footer lines: "BMS & Viben - Jithendira"
  for (const line of footer) y = centered(page, fonts.bold, line, 14, y) - 3.5;

  return doc.save();
}
