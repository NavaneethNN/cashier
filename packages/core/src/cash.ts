/**
 * Staff cash & card declarations (client-safe, pure).
 *
 * Money is integer paise everywhere: parsed from typed text without floating
 * point, added as integers, and only formatted as rupees for display. A
 * difference is declared − expected (Vista): below zero is a shortage, above
 * zero an excess, and zero is balanced (no tolerance: every paisa counts).
 */
import { normalizeExpression } from "./quantity";
import { cleanVoucherDescription, MAX_VOUCHERS, VOUCHER_DESCRIPTION_MAX, type VoucherInput } from "./vouchers";

/** Notes counted by staff, in paise, largest first. ₹2000 is not accepted. */
export const NOTES = [50000, 20000, 10000, 5000, 2000, 1000] as const;
export type Note = (typeof NOTES)[number];
/** The coins line: its "count" is the coins amount in paise (1 paisa × count). */
export const COINS = 1;
/** Every denomination stored for a declaration. */
export const DENOMINATIONS: readonly number[] = [...NOTES, COINS];

/** Differences within this many paise count as balanced (the owner chose exactly ₹0). */
export const TOLERANCE_PAISE = 0;

/** Most notes of one kind on one declaration. */
export const MAX_NOTE_COUNT = 100_000;
/** Largest amount accepted anywhere: ₹1 crore. */
export const MAX_PAISE = 1_000_000_000;
const MAX_TERMS = 50;

export type Parsed = { ok: true; value: number } | { ok: false; error: string };

/**
 * Splits "1200+350-50" into signed terms. Shared by counts and amounts; a
 * leading "+" is allowed, a leading "-" is not (nothing here is negative).
 */
function terms(raw: unknown): { ok: true; terms: { sign: 1 | -1; text: string }[] } | { ok: false; error: string } {
  const text = typeof raw === "number" ? String(raw) : typeof raw === "string" ? normalizeExpression(raw) : "";
  if (text === "") return { ok: true, terms: [] };
  const out: { sign: 1 | -1; text: string }[] = [];
  let sign: 1 | -1 | null = 1;
  let first = true;
  for (const token of text.match(/[+-]|[^+-]+/g) ?? []) {
    if (token === "+" || token === "-") {
      if (sign !== null && !first) return { ok: false, error: "Two signs in a row" };
      if (first && token === "-") return { ok: false, error: "Cannot be negative" };
      sign = token === "-" ? -1 : 1;
      first = false;
      continue;
    }
    if (sign === null) return { ok: false, error: "Enter a number" };
    out.push({ sign, text: token });
    sign = null;
    first = false;
    if (out.length > MAX_TERMS) return { ok: false, error: "Too many numbers" };
  }
  if (sign !== null) return { ok: false, error: out.length === 0 ? "Enter a number" : "Finish the sum" };
  return { ok: true, terms: out };
}

/** A count of notes: a whole number (sums allowed, e.g. "10+5"); blank is 0. */
export function parseCount(raw: unknown): Parsed {
  const t = terms(raw);
  if (!t.ok) return t;
  let total = 0;
  for (const { sign, text } of t.terms) {
    if (!/^\d+$/.test(text)) return { ok: false, error: "Whole notes only" };
    const n = Number(text);
    if (n > MAX_NOTE_COUNT) return { ok: false, error: "Too many" };
    total += sign * n;
  }
  if (total < 0) return { ok: false, error: "Cannot be negative" };
  if (total > MAX_NOTE_COUNT) return { ok: false, error: "Too many" };
  return { ok: true, value: total };
}

/** "1,500.50" style rupee text → paise, exactly (no floating point). */
function termPaise(text: string): number | null {
  const m = /^(\d+)(?:\.(\d{0,2}))?$/.exec(text);
  if (!m) return null;
  const rupees = Number(m[1]);
  const paise = Number((m[2] ?? "").padEnd(2, "0"));
  if (rupees > MAX_PAISE / 100) return null;
  return rupees * 100 + paise;
}

/** An amount in rupees with up to 2 decimals (sums allowed, e.g. "1200+350.50") → paise; blank is 0. */
export function parseAmount(raw: unknown): Parsed {
  const t = terms(raw);
  if (!t.ok) return t;
  let total = 0;
  for (const { sign, text } of t.terms) {
    const p = termPaise(text);
    if (p === null) return { ok: false, error: /\.\d{3}/.test(text) ? "Max 2 decimals (paise)" : "Enter an amount" };
    total += sign * p;
  }
  if (total < 0) return { ok: false, error: "Cannot be negative" };
  if (total > MAX_PAISE) return { ok: false, error: "Too large" };
  return { ok: true, value: total };
}

export type OptionalParsed = { ok: true; value: number | null } | { ok: false; error: string };

/** Like parseAmount, but blank means "not entered" (null), e.g. a Vista figure not typed yet. */
export function parseOptionalAmount(raw: unknown): OptionalParsed {
  if (raw === null || raw === undefined || (typeof raw === "string" && normalizeExpression(raw) === "")) return { ok: true, value: null };
  return parseAmount(raw);
}

/** Note counts (by denomination in paise) plus the coins amount → cash total in paise. */
export function cashTotal(counts: Readonly<Record<number, number>>): number {
  let total = 0;
  for (const d of DENOMINATIONS) total += d * (counts[d] ?? 0);
  return total;
}

/** The amount of one line: denomination × count. */
export function lineAmount(denomination: number, count: number): number {
  return denomination * count;
}

const rupees = new Intl.NumberFormat("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const rupeesShort = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2, minimumFractionDigits: 0 });

/** 150050 → "₹1,500.50"; negative amounts get a minus sign. */
export function formatRupees(paise: number): string {
  return `${paise < 0 ? "−" : ""}₹${rupees.format(Math.abs(paise) / 100)}`;
}

/** For sentences: 3000 → "₹30", 3050 → "₹30.50" (always the absolute amount). */
export function formatRupeesShort(paise: number): string {
  const abs = Math.abs(paise);
  return `₹${abs % 100 === 0 ? rupeesShort.format(abs / 100) : rupees.format(abs / 100)}`;
}

/** Note label: 50000 → "₹500". */
export function noteLabel(denomination: number): string {
  return denomination === COINS ? "Coins" : `₹${denomination / 100}`;
}

/** Paise → text for an input field ("1500", "1500.5"). */
export function amountText(paise: number | null | undefined): string {
  if (paise === null || paise === undefined) return "";
  const r = Math.floor(paise / 100);
  const p = paise % 100;
  return p === 0 ? String(r) : `${r}.${String(p).padStart(2, "0").replace(/0$/, "")}`;
}

export type Outcome = "short" | "excess" | "balanced";

export function outcome(diffPaise: number): Outcome {
  if (Math.abs(diffPaise) <= TOLERANCE_PAISE) return "balanced";
  return diffPaise < 0 ? "short" : "excess";
}

export type Reconciliation = {
  cashDiff: number;
  cardDiff: number;
  overall: number;
  cash: Outcome;
  card: Outcome;
  overallOutcome: Outcome;
  summary: string;
};

/** declared − expected for cash and card, the overall difference and the plain-language summary. */
export function reconcile(declared: { cash: number; card: number }, expected: { cash: number; card: number }): Reconciliation {
  const cashDiff = declared.cash - expected.cash;
  const cardDiff = declared.card - expected.card;
  const overall = cashDiff + cardDiff;
  return {
    cashDiff,
    cardDiff,
    overall,
    cash: outcome(cashDiff),
    card: outcome(cardDiff),
    overallOutcome: outcome(overall),
    summary: summarize(cashDiff, cardDiff),
  };
}

function part(diff: number, what: "cash" | "card"): string {
  const o = outcome(diff);
  return o === "balanced" ? `${what === "cash" ? "Cash" : "Card"} balanced` : `${formatRupeesShort(diff)} ${o} in ${what}`;
}

function overallText(overall: number): string {
  const o = outcome(overall);
  return o === "balanced" ? "no shortage" : `${formatRupeesShort(overall)} ${o}`;
}

/**
 * One sentence for people, e.g.
 *  "₹30 short in cash, ₹30 excess in card. Overall: no shortage."
 *  "₹30 short in cash. Card balanced. Overall: ₹30 short."
 *  "Cash and card balanced."
 */
export function summarize(cashDiff: number, cardDiff: number): string {
  const cash = outcome(cashDiff);
  const card = outcome(cardDiff);
  if (cash === "balanced" && card === "balanced") return "Cash and card balanced.";
  const overall = overallText(cashDiff + cardDiff);
  if (cash !== "balanced" && card !== "balanced") return `${part(cashDiff, "cash")}, ${part(cardDiff, "card")}. Overall: ${overall}.`;
  return `${part(cashDiff, "cash")}. ${part(cardDiff, "card")}. Overall: ${overall}.`;
}

/** "you have ₹30 shortage" / "you have ₹30 excess" / "you have no shortage", from the overall difference. */
export function youHave(overall: number): string {
  const o = outcome(overall);
  if (o === "balanced") return "you have no shortage";
  return `you have ${formatRupeesShort(overall)} ${o === "short" ? "shortage" : "excess"}`;
}

/** The question a staff member sees when the admin corrects their figures. */
export function editRequestMessage(overall: number): string {
  return `An edit in cash denomination has been done. After the edits ${youHave(overall)}. Do you approve this?`;
}

export const EDIT_AGREEMENT = "By clicking Approve you agree that this is the total you submitted today.";

export type CashStatus = "SUBMITTED" | "EDIT_PENDING" | "LOCK_PENDING" | "LOCKED";

export const CASH_STATUS_LABEL: Record<CashStatus, string> = {
  SUBMITTED: "Submitted",
  EDIT_PENDING: "Edit waiting for approval",
  LOCK_PENDING: "Lock waiting for OK",
  LOCKED: "Locked",
};

/** Counts keyed by denomination (paise) → a full map with every denomination (missing = 0). */
export function fullCounts(lines: { denomination: number; count: number }[]): Record<number, number> {
  const out: Record<number, number> = Object.fromEntries(DENOMINATIONS.map((d) => [d, 0]));
  for (const l of lines) if (DENOMINATIONS.includes(l.denomination)) out[l.denomination] = l.count;
  return out;
}

/**
 * A declaration as typed. `change` (Morning / Mid shifts) is the change cash
 * handed to another staff member (`changeTo`, a user id): it is part of the
 * cash. `vouchers` are vouchers taken instead of cash, each with its amount
 * and the id of its live photo: part of the cash too.
 */
export type DeclarationInput = {
  notes: Record<string, string>;
  coins: string;
  card: string;
  change?: string;
  changeTo?: string;
  vouchers?: VoucherInput[];
};
/**
 * `cash` is notes + coins + change cash + vouchers; `change` is the change
 * cash alone, `voucher` the vouchers' total and `vouchers` each one.
 */
export type DeclarationFigures = {
  counts: Record<number, number>;
  cash: number;
  card: number;
  change: number;
  voucher: number;
  vouchers: ParsedVoucher[];
};
/** A voucher as submitted: a photo (when voucher photos are on), or a description (when off; optional with a photo). */
export type ParsedVoucher = { amount: number; photoId: string | null; description: string | null };
export type FieldErrors = Record<string, string>;

/**
 * Parses a declaration as typed (notes "500" → "12", coins "35.50", card "1200+350",
 * change "2000"): every note count, the coins, the card amount and the change cash,
 * with per-field errors keyed "note:50000", "coins", "card" and "change". Totals are
 * computed here, never taken from the client.
 */
export function parseDeclaration(
  input: unknown,
  /** `voucherPhoto`: each voucher needs a photo (Admin → Settings → Voucher photo); otherwise a description. */
  { voucherPhoto = true }: { voucherPhoto?: boolean } = {},
): { ok: true; figures: DeclarationFigures } | { ok: false; errors: FieldErrors } {
  const errors: FieldErrors = {};
  const raw = (input ?? {}) as Partial<DeclarationInput>;
  const notes = raw.notes && typeof raw.notes === "object" ? raw.notes : {};
  for (const key of Object.keys(notes)) if (!NOTES.includes(Number(key) as Note)) errors.form = "Unknown note.";
  const counts: Record<number, number> = {};
  for (const d of NOTES) {
    const p = parseCount(notes[String(d)] ?? "");
    if (p.ok) counts[d] = p.value;
    else errors[`note:${d}`] = p.error;
  }
  const coins = parseAmount(raw.coins ?? "");
  if (coins.ok) counts[COINS] = coins.value;
  else errors.coins = coins.error;
  const card = parseAmount(raw.card ?? "");
  if (!card.ok) errors.card = card.error;
  const change = parseAmount(raw.change ?? "");
  if (!change.ok) errors.change = change.error;
  const vouchers = parseVouchers(raw.vouchers, errors, voucherPhoto);
  if (Object.keys(errors).length || !card.ok || !change.ok) return { ok: false, errors };
  const voucher = vouchers.reduce((s, v) => s + v.amount, 0);
  const cash = cashTotal(counts) + change.value + voucher;
  if (cash > MAX_PAISE) return { ok: false, errors: { form: "The cash total is too large." } };
  return { ok: true, figures: { counts, cash, card: card.value, change: change.value, voucher, vouchers } };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The vouchers as typed: each needs an amount above zero, and a photo (`photo`) or else a
 * description. Errors go on "voucher:<i>" (the amount), "voucherPhoto:<i>" (the photo) and
 * "voucherNote:<i>" (the description). Without photos a photo id sent anyway is not kept.
 */
function parseVouchers(raw: unknown, errors: FieldErrors, photo: boolean): ParsedVoucher[] {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) {
    errors.form = "Invalid vouchers.";
    return [];
  }
  if (raw.length > MAX_VOUCHERS) {
    errors.form = `Add at most ${MAX_VOUCHERS} vouchers.`;
    return [];
  }
  const out: ParsedVoucher[] = [];
  const seen = new Set<string>();
  raw.forEach((v: unknown, i) => {
    const item = (v ?? {}) as Partial<VoucherInput>;
    const amount = parseAmount(typeof item.amount === "string" ? item.amount : "");
    let ok = amount.ok && amount.value > 0;
    if (!amount.ok) errors[`voucher:${i}`] = amount.error;
    else if (amount.value <= 0) errors[`voucher:${i}`] = "Enter the voucher amount.";
    const description = cleanVoucherDescription(item.description);
    if (description.length > VOUCHER_DESCRIPTION_MAX) {
      errors[`voucherNote:${i}`] = `Keep it under ${VOUCHER_DESCRIPTION_MAX} characters.`;
      ok = false;
    }
    let photoId: string | null = null;
    if (photo) {
      const id = typeof item.photoId === "string" ? item.photoId : "";
      if (!UUID.test(id)) errors[`voucherPhoto:${i}`] = "Take a photo of the voucher.";
      else if (seen.has(id.toLowerCase())) errors[`voucherPhoto:${i}`] = "Take a new photo for this voucher.";
      if (!UUID.test(id) || seen.has(id.toLowerCase())) ok = false;
      else photoId = id.toLowerCase();
      seen.add(id.toLowerCase());
    } else if (!description) {
      errors[`voucherNote:${i}`] = "Say what the voucher is for.";
      ok = false;
    }
    if (ok && amount.ok) out.push({ amount: amount.value, photoId, description: description || null });
  });
  return out;
}

/** Figures → the text the form fields show (the change cash is not edited there). */
export function declarationText(f: { counts: Record<number, number>; card: number }): DeclarationInput {
  return {
    notes: Object.fromEntries(NOTES.map((d) => [String(d), f.counts[d] ? String(f.counts[d]) : ""])),
    coins: f.counts[COINS] ? amountText(f.counts[COINS]) : "",
    card: f.card ? amountText(f.card) : "",
  };
}

/** Totals while typing: invalid fields count as 0 (the form shows their errors). `cash` includes the change cash and vouchers. */
export function liveTotals(v: DeclarationInput): { cash: number; coins: number; card: number; change: number; voucher: number } {
  let notes = 0;
  for (const d of NOTES) {
    const p = parseCount(v.notes[String(d)] ?? "");
    if (p.ok) notes += lineAmount(d, p.value);
  }
  const coins = parseAmount(v.coins);
  const card = parseAmount(v.card);
  const change = parseAmount(v.change ?? "");
  const c = coins.ok ? coins.value : 0;
  const ch = change.ok ? change.value : 0;
  let voucher = 0;
  for (const x of v.vouchers ?? []) {
    const p = parseAmount(x.amount);
    if (p.ok) voucher += p.value;
  }
  return { cash: notes + c + ch + voucher, coins: c, card: card.ok ? card.value : 0, change: ch, voucher };
}

/** True when every field parses. */
export function isTotalsValid(v: DeclarationInput): boolean {
  return parseDeclaration(v).ok;
}

export const EMPTY_DECLARATION: DeclarationInput = { notes: {}, coins: "", card: "" };

/** How far back the staff cash page lists finished days and handovers (open ones are always listed). */
export const STAFF_CASH_HISTORY_DAYS = 60;
