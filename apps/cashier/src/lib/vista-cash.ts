import type { CellValue, Grid } from "./xls-read";

/*
 * Vista's "Cashier Shift Summary" (Crystal Reports export, .xls), read for the
 * admin's Cash & card reconciliation.
 *
 * Layout: a "Report Date : <from> till <to>" line, then blocks (Box Office - POS,
 * Concessions, Web, BookMyShow, Total), each starting with a row whose next cells
 * are "txtUserName | txtPayName | txtAmountName". In a block every user starts
 * with "NAME (Vista user no.) | payment type | amount", then one row per further
 * payment type, then "Total : | amount". The Total block lists every payment
 * type for the whole report.
 *
 * Cash = "Cash"; card = "Credit Card" + "PAYTMEDCWL" (Paytm card machine). Other
 * types (vouchers, aggregators, online) are not money in anyone's hand.
 *
 * Every amount is checked to the paisa: each user's rows against their Total,
 * and every payment type across users against the Total block. Anything that
 * does not add up refuses the file. Pure, so it is unit-tested.
 */

export class ShiftSummaryError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ShiftSummaryError";
  }
}

export const CASH_TYPES = ["cash"];
export const CARD_TYPES = ["credit card", "paytmedcwl"];

export type VistaCashier = {
  /** Vista user number, as text (matches a Staff ID). */
  vistaId: string;
  name: string;
  /** Paise. */
  cash: number;
  card: number;
  /** Card split: Credit Card and Paytm (PAYTMEDCWL). */
  creditCard: number;
  paytm: number;
  /** Payment types that are neither cash nor card, with their amounts. */
  other: { type: string; amount: number }[];
  total: number;
  /** Report blocks this user appears in (e.g. Concessions). */
  blocks: string[];
};

export type ShiftSummary = {
  /** Report period, as printed. */
  period: string;
  /** Business date the report starts on (YYYY-MM-DD) and the date it ends on. */
  from: string;
  to: string;
  /** Users with a Vista user number (web terminals, with negative numbers, are left out). */
  cashiers: VistaCashier[];
  /** Grand total, paise. */
  total: number;
};

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

const notThisReport = () =>
  new ShiftSummaryError("This is not Vista's Cashier Shift Summary. Export the Cashier Shift Summary report to Excel and upload it.");

const rupees = (p: number) =>
  `₹${(p / 100).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** An amount cell, exactly, in paise. */
export function paiseOf(v: CellValue, where: string): number {
  if (typeof v !== "number" || !Number.isFinite(v)) throw new ShiftSummaryError(`${where}: the amount is missing or not a number.`);
  const p = Math.round(v * 100);
  if (Math.abs(v * 100 - p) > 1e-4) throw new ShiftSummaryError(`${where}: ${v} is not an amount in rupees and paise.`);
  return p;
}

/** "Thu, 10 Dec, 2026, 6:00 AM" → "2026-12-10". */
function dateOf(text: string): string | null {
  const m = /(\d{1,2})\s+([A-Za-z]{3})[A-Za-z]*,?\s+(\d{4})/.exec(text);
  if (!m) return null;
  const month = MONTHS.indexOf(m[2].toLowerCase());
  if (month < 0) return null;
  const d = Number(m[1]);
  if (d < 1 || d > 31) return null;
  return `${m[3]}-${String(month + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

const str = (v: CellValue) => (typeof v === "string" ? v.trim() : "");
const isTotalRow = (v: CellValue) => /^total\s*:$/i.test(str(v));
const isBlockHeader = (row: CellValue[]) => str(row[1]).toLowerCase() === "txtusername";
const USER = /^(.*?)\s*\((-?\d+)\)$/;

type Block = { name: string; users: { vistaId: string; name: string; lines: { type: string; amount: number }[]; total: number }[] };

export function parseShiftSummary(grids: Grid[]): ShiftSummary {
  const rows = grids.find((g) => g.rows.some(isBlockHeader))?.rows;
  if (!rows) throw notThisReport();

  const head = rows.map((r) => str(r[0])).find((t) => /^report date\s*:/i.test(t));
  if (!head) throw notThisReport();
  const period = head.replace(/^report date\s*:\s*/i, "");
  const [fromText, toText] = period.split(/\s+till\s+/i);
  const from = fromText ? dateOf(fromText) : null;
  const to = toText ? dateOf(toText) : null;
  if (!from || !to) throw new ShiftSummaryError(`The report period “${period}” could not be read.`);

  const blocks: Block[] = [];
  let block: Block | null = null;
  let user: Block["users"][number] | null = null;
  rows.forEach((row, i) => {
    const line = `Row ${i + 1}`;
    const c0 = str(row[0]);
    if (isBlockHeader(row)) {
      if (user) throw new ShiftSummaryError(`${line}: the previous user has no Total row.`);
      block = { name: c0, users: [] };
      blocks.push(block);
      return;
    }
    if (!block) return; // the heading lines
    if (/^txtstamp$/i.test(c0)) return; // page footer
    if (isTotalRow(row[0])) {
      if (!user) throw new ShiftSummaryError(`${line}: a Total row without a user.`);
      user.total = paiseOf(row[1], line);
      const sum = user.lines.reduce((s, l) => s + l.amount, 0);
      if (sum !== user.total)
        throw new ShiftSummaryError(`${user.name}: the payment rows add up to ${rupees(sum)}, but the report's total is ${rupees(user.total)}.`);
      user = null;
      return;
    }
    const type = str(row[1]);
    if (c0) {
      if (user) throw new ShiftSummaryError(`${line}: ${user.name} has no Total row.`);
      const m = USER.exec(c0) ?? (/^\(all\)$/i.test(c0) ? [c0, "All", "0"] : null);
      if (!m) throw new ShiftSummaryError(`${line}: “${c0}” is not a user with a Vista user number.`);
      const vistaId = m[2];
      const name = m[1].replace(new RegExp(`\\s+${vistaId}$`), "").replace(/\s+/g, " ").trim() || (block as Block).name;
      user = { vistaId, name, lines: [], total: 0 };
      (block as Block).users.push(user);
    }
    if (!type && row[2] == null) return; // blank row
    if (!user) throw new ShiftSummaryError(`${line}: a payment row without a user.`);
    if (!type) throw new ShiftSummaryError(`${line}: the payment type is missing.`);
    user.lines.push({ type, amount: paiseOf(row[2], line) });
  });
  if (user) throw new ShiftSummaryError(`${(user as Block["users"][number]).name} has no Total row.`);

  const totalBlock = blocks.find((b) => b.name.toLowerCase() === "total");
  const userBlocks = blocks.filter((b) => b !== totalBlock);
  if (!totalBlock || totalBlock.users.length !== 1 || userBlocks.length === 0)
    throw new ShiftSummaryError("The report's Total section is missing. Export the whole Cashier Shift Summary.");

  // Every payment type across all users must equal the Total section's figure.
  const byType = new Map<string, number>();
  for (const b of userBlocks) for (const u of b.users) for (const l of u.lines) byType.set(l.type.toLowerCase(), (byType.get(l.type.toLowerCase()) ?? 0) + l.amount);
  const grand = totalBlock.users[0];
  const grandTypes = new Map(grand.lines.map((l) => [l.type.toLowerCase(), l]));
  for (const [type, sum] of byType) {
    const g = grandTypes.get(type);
    if (!g || g.amount !== sum)
      throw new ShiftSummaryError(`${g?.type ?? type}: the users add up to ${rupees(sum)}, but the report's Total is ${rupees(g?.amount ?? 0)}.`);
  }
  for (const [type, g] of grandTypes)
    if (!byType.has(type) && g.amount !== 0) throw new ShiftSummaryError(`${g.type}: in the report's Total (${rupees(g.amount)}) but under no user.`);

  // One entry per Vista user number (a user can appear in more than one block).
  const cashiers = new Map<string, VistaCashier>();
  for (const b of userBlocks)
    for (const u of b.users) {
      if (Number(u.vistaId) <= 0) continue;
      const c = cashiers.get(u.vistaId) ?? { vistaId: u.vistaId, name: u.name, cash: 0, card: 0, creditCard: 0, paytm: 0, other: [], total: 0, blocks: [] };
      if (!c.blocks.includes(b.name)) c.blocks.push(b.name);
      c.total += u.total;
      for (const l of u.lines) {
        const t = l.type.toLowerCase();
        if (CASH_TYPES.includes(t)) c.cash += l.amount;
        else if (t === "credit card") c.creditCard += l.amount;
        else if (t === "paytmedcwl") c.paytm += l.amount;
        else {
          const o = c.other.find((x) => x.type.toLowerCase() === t);
          if (o) o.amount += l.amount;
          else c.other.push({ type: l.type, amount: l.amount });
        }
      }
      c.card = c.creditCard + c.paytm;
      cashiers.set(u.vistaId, c);
    }

  return { period, from, to, cashiers: [...cashiers.values()], total: grand.total };
}

/** Has cash or card rows: someone who could hold money (not a voucher/aggregator/online user). */
export const handlesMoney = (c: VistaCashier) => c.cash !== 0 || c.card !== 0 || c.other.length === 0;

/** What an upload does (or would do) for one Vista user. */
export type VistaCashAction =
  /** Vista figures are written (new or changed). */
  | "fill"
  /** Already the same. */
  | "unchanged"
  /** Locked with the same figures. */
  | "locked"
  /** Locked with different Vista figures: never changed, only reported. */
  | "locked-differs"
  /** A correction or lock request is waiting for the staff member. */
  | "pending"
  | "week-off"
  /** Negative cash or card (refunds): enter by hand. */
  | "negative"
  | "inactive"
  /** No staff account has this Vista user number as its Staff ID. */
  | "no-staff"
  /** Not on duty that day and nothing taken: nothing to record. */
  | "nothing"
  /** The uploader's own line (a duty officer): another duty officer or the admin fills it. */
  | "own";

export type VistaCashLine = {
  vistaId: string;
  vistaName: string;
  staff: { userId: string; fullName: string } | null;
  cash: number;
  card: number;
  creditCard: number;
  paytm: number;
  other: { type: string; amount: number }[];
  /** Vista figures saved before this upload. */
  previous: { cash: number | null; card: number | null } | null;
  /** The staff member's declaration, when submitted. */
  declared: { cash: number; card: number } | null;
  action: VistaCashAction;
};

export type VistaCashPlan = {
  date: string;
  period: string;
  fileName: string;
  /** Grand total of the report, paise. */
  total: number;
  lines: VistaCashLine[];
  /** On the day's cash list but not in the report. */
  notInReport: { fullName: string; username: string }[];
  /** Users of vouchers, aggregators and online sales, left out. */
  otherUsers: number;
  /** Set once applied: how many people's figures were written. */
  applied?: number;
};

/* ------------------------------------------------------------------ */
/* The saved report: who must declare                                  */
/* ------------------------------------------------------------------ */

/** One Vista user of a saved report (paise). `userId` is null when no staff account has their Vista user number as Staff ID. */
export type VistaReportLine = {
  vistaId: string;
  vistaName: string;
  userId: string | null;
  cash: number;
  card: number;
  creditCard: number;
  paytm: number;
};

/** A saved Cashier Shift Summary for one business date. */
export type VistaReportView = {
  businessDate: string;
  fileName: string;
  period: string;
  lines: VistaReportLine[];
  uploadedAt: Date;
  uploadedBy: string | null;
};

/** Took cash or card in Vista: the people who must declare once the report is in. */
export const tookMoney = (l: Pick<VistaReportLine, "cash" | "card">) => l.cash !== 0 || l.card !== 0;

/** The lines saved for a plan: every Vista user who handles money and took some. */
export const reportLines = (plan: Pick<VistaCashPlan, "lines">): VistaReportLine[] =>
  plan.lines.filter(tookMoney).map((l) => ({
    vistaId: l.vistaId,
    vistaName: l.vistaName,
    userId: l.staff?.userId ?? null,
    cash: l.cash,
    card: l.card,
    creditCard: l.creditCard,
    paytm: l.paytm,
  }));

/** Staff who must declare for a saved report (matched to a staff account and took money). */
export const mustDeclare = (lines: VistaReportLine[]) =>
  new Set(lines.filter((l) => l.userId !== null && tookMoney(l)).map((l) => l.userId!));

/** Read a report's lines back from JSON, ignoring anything malformed. */
export function linesOf(raw: unknown): VistaReportLine[] {
  if (!Array.isArray(raw)) return [];
  const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
  return raw.flatMap((x) => {
    if (!x || typeof x !== "object") return [];
    const l = x as Record<string, unknown>;
    if (typeof l.vistaId !== "string") return [];
    return [
      {
        vistaId: l.vistaId,
        vistaName: typeof l.vistaName === "string" ? l.vistaName : l.vistaId,
        userId: typeof l.userId === "string" ? l.userId : null,
        cash: n(l.cash),
        card: n(l.card),
        creditCard: n(l.creditCard),
        paytm: n(l.paytm),
      },
    ];
  });
}
