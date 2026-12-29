/**
 * Screen seat layouts and show ordering windows, copied from Qros (packages/core/seats.ts).
 * Pure, so the guest page uses the same rules. Unlike Qros, the windows are settings
 * (Admin → Settings) so the duty officer can tune them; the defaults are Qros's.
 */
import { QrInputError } from "./errors";

export type SeatRow = { row: string; seats: number };
export const DELIVERIES = ["seat", "interval", "collect"] as const;
export type Delivery = (typeof DELIVERIES)[number];

export const DELIVERY_LABEL: Record<Delivery, string> = {
  seat: "To my seat",
  interval: "To my seat at the interval",
  collect: "I'll collect at the counter",
};

/**
 * Orders one screen takes per window: two for each seat, and never fewer than 150. A full hall
 * ordering at the interval must get through (a flat 150 stopped a 3-screen rush near 900 orders in
 * 30 minutes); a flood still stops well short of filling the kitchen screens.
 */
export function screenOrderLimit(seatRows: readonly SeatRow[]): number {
  const seats = seatRows.reduce((n, r) => n + Math.max(0, r.seats), 0);
  return Math.max(150, 2 * seats);
}

/** "A-E:25, F:20" -> rows A..E with 25 seats and F with 20. One letter per row, up to 60 seats. */
export function parseSeatLayout(input: string): SeatRow[] {
  const rows: SeatRow[] = [];
  for (const part of input
    .toUpperCase()
    .split(/[,\n]/)
    .map((p) => p.trim())
    .filter(Boolean)) {
    const m = /^([A-Z])(?:\s*-\s*([A-Z]))?\s*:\s*(\d{1,2})$/.exec(part);
    if (!m) throw new QrInputError(`"${part}" isn't a row. Write rows like A-E:25 or F:20.`);
    const from = m[1]!;
    const to = m[2] ?? from;
    const seats = Number(m[3]);
    if (seats < 1 || seats > 60) throw new QrInputError("A row can have 1 to 60 seats.");
    if (to < from) throw new QrInputError(`"${part}" goes backwards.`);
    for (let c = from.charCodeAt(0); c <= to.charCodeAt(0); c++) {
      const row = String.fromCharCode(c);
      if (rows.some((r) => r.row === row)) throw new QrInputError(`Row ${row} is listed twice.`);
      rows.push({ row, seats });
    }
  }
  if (rows.length === 0) throw new QrInputError("Add at least one row, like A-J:20.");
  return rows.slice().sort((a, b) => a.row.localeCompare(b.row));
}

/** The reverse of parseSeatLayout, merging neighbouring rows of the same size: "A-E:25, F:20". */
export function formatSeatLayout(rows: readonly SeatRow[]): string {
  const parts: string[] = [];
  let start = 0;
  for (let i = 1; i <= rows.length; i++) {
    const r = rows[i];
    const prev = rows[i - 1]!;
    if (r && r.seats === prev.seats && r.row.charCodeAt(0) === prev.row.charCodeAt(0) + 1) continue;
    const first = rows[start]!.row;
    parts.push(`${first === prev.row ? first : `${first}-${prev.row}`}:${prev.seats}`);
    start = i;
  }
  return parts.join(", ");
}

/** Stored JSON rows, with anything malformed dropped. */
export function cleanSeatRows(raw: unknown): SeatRow[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((r): r is SeatRow => typeof r?.row === "string" && /^[A-Z]$/.test(r.row) && Number.isInteger(r?.seats) && r.seats >= 1 && r.seats <= 60);
}

/** "f12" -> "F12" if that seat exists in the layout, else null. */
export function normalizeSeat(rows: readonly SeatRow[], seat: string): string | null {
  const m = /^\s*([A-Za-z])\s*-?\s*(\d{1,2})\s*$/.exec(seat);
  if (!m) return null;
  const row = m[1]!.toUpperCase();
  const n = Number(m[2]);
  const r = rows.find((x) => x.row === row);
  return r && n >= 1 && n <= r.seats ? `${row}${n}` : null;
}

/** Stored seats nobody can sit in ("F12"), limited to seats the layout has. */
export function cleanBlockedSeats(raw: unknown, rows: readonly SeatRow[]): string[] {
  if (!Array.isArray(raw)) return [];
  return [...new Set(raw.filter((s): s is string => typeof s === "string" && normalizeSeat(rows, s) === s))];
}

/** "F12, G3-G5" -> F12, G3, G4, G5, in row then seat order. Empty: none. */
export function parseBlockedSeats(input: string, rows: readonly SeatRow[]): string[] {
  const seats: string[] = [];
  for (const part of input
    .toUpperCase()
    .split(/[,\n]/)
    .map((p) => p.trim())
    .filter(Boolean)) {
    const m = /^([A-Z])\s*(\d{1,2})(?:\s*-\s*([A-Z])?\s*(\d{1,2}))?$/.exec(part);
    if (!m || (m[3] && m[3] !== m[1])) throw new QrInputError(`"${part}" isn't a seat. Write seats like F12 or G3-G5.`);
    const from = Number(m[2]);
    const to = m[4] ? Number(m[4]) : from;
    if (to < from) throw new QrInputError(`"${part}" goes backwards.`);
    for (let n = from; n <= to; n++) {
      const seat = normalizeSeat(rows, `${m[1]}${n}`);
      if (!seat) throw new QrInputError(`Seat ${m[1]}${n} isn't in the seat rows.`);
      if (!seats.includes(seat)) seats.push(seat);
    }
  }
  return seats.sort((a, b) => a[0]!.localeCompare(b[0]!) || Number(a.slice(1)) - Number(b.slice(1)));
}

/** The reverse of parseBlockedSeats: "F12, G3-G5". */
export function formatBlockedSeats(seats: readonly string[]): string {
  const parts: string[] = [];
  for (let i = 0; i < seats.length;) {
    const row = seats[i]![0];
    const first = Number(seats[i]!.slice(1));
    let n = 1;
    while (seats[i + n] === `${row}${first + n}`) n++;
    parts.push(n === 1 ? seats[i]! : `${seats[i]}-${row}${first + n - 1}`);
    i += n;
  }
  return parts.join(", ");
}

/** Minutes, kept in app_settings under `qr_windows`. */
export type QrWindows = {
  /** Orders open this long before the show starts. */
  opensMin: number;
  /** Orders close this long before the show ends. */
  closesMin: number;
  /** Last order for interval delivery, this long before the interval. */
  intervalCutoffMin: number;
};

export const DEFAULT_WINDOWS: QrWindows = { opensMin: 30, closesMin: 10, intervalCutoffMin: 5 };

const inRange = (v: unknown, max: number): v is number => typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= max;

/** Stored or submitted windows, falling back to the defaults for anything out of range. */
export function cleanWindows(raw: unknown): QrWindows {
  const o = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  return {
    opensMin: inRange(o.opensMin, 180) ? o.opensMin : DEFAULT_WINDOWS.opensMin,
    closesMin: inRange(o.closesMin, 120) ? o.closesMin : DEFAULT_WINDOWS.closesMin,
    intervalCutoffMin: inRange(o.intervalCutoffMin, 60) ? o.intervalCutoffMin : DEFAULT_WINDOWS.intervalCutoffMin,
  };
}

export interface ShowTimes {
  startsAt: Date;
  intervalAt: Date | null;
  endsAt: Date;
  isCancelled: boolean;
}

export function isOrderable(show: ShowTimes, now = new Date(), w: QrWindows = DEFAULT_WINDOWS): boolean {
  const t = now.getTime();
  return !show.isCancelled && t >= show.startsAt.getTime() - w.opensMin * 60_000 && t <= show.endsAt.getTime() - w.closesMin * 60_000;
}

/**
 * Delivery choices a guest has right now for this show, limited to the ones turned on in
 * Settings (`enabled`; the pilot starts with interval and collect).
 */
export function deliveryChoices(show: ShowTimes, now = new Date(), w: QrWindows = DEFAULT_WINDOWS, enabled: readonly Delivery[] = DELIVERIES): Delivery[] {
  if (!isOrderable(show, now, w)) return [];
  const choices: Delivery[] = [];
  if (enabled.includes("seat")) choices.push("seat");
  if (enabled.includes("interval") && show.intervalAt && now.getTime() <= show.intervalAt.getTime() - w.intervalCutoffMin * 60_000) {
    choices.push("interval");
  }
  if (enabled.includes("collect")) choices.push("collect");
  return choices;
}

/** Without show times there is no interval to deliver at. */
export function deliveriesNow(enabled: readonly Delivery[], useShows: boolean): Delivery[] {
  return DELIVERIES.filter((d) => enabled.includes(d) && (useShows || d !== "interval"));
}

/** Stored or submitted delivery choices; unknown values dropped, order kept as in DELIVERIES. */
export function cleanDeliveries(raw: unknown): Delivery[] {
  if (!Array.isArray(raw)) return [];
  return DELIVERIES.filter((d) => raw.includes(d));
}
