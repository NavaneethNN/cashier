import { type GuestOrderCard, HISTORY_MAX, HISTORY_MS } from "@kg/qr/guest-history";
import { ORDER_STATUSES } from "@kg/qr/order-status";

/*
 * The guest's order history, in this browser's localStorage: it outlives the tab (scanning the QR code again opens a
 * new one) and, unlike a cookie, isn't sent along with every request. For each order: its id and secret, to ask the
 * server how it is now, and how it was when last seen, so the page opens at once and still shows the order number
 * where the hall has no signal. After HISTORY_MS an order is removed from the phone.
 */

export type KeptOrder = {
  id: string;
  /** The secret in the order's link (`guest_key`): whoever has it can see the order. */
  key: string;
  number: number;
  /** The screen's QR code it was ordered from, and the staff's pass for a test order: the way back to the menu. */
  token: string;
  test: string | null;
  /** When it was placed, by this phone's clock. */
  at: number;
  /** As the server last told it. Null until then. */
  card: GuestOrderCard | null;
};

export const HISTORY_KEY = "qr-orders";

export const trackerPath = (o: { id: string; key: string }) => `/q/order/${o.id}?k=${o.key}`;
const withTest = (path: string, test: string | null) => (test ? `${path}?test=${encodeURIComponent(test)}` : path);
export const menuPath = (token: string, test: string | null) => withTest(`/q/${token}`, test);
export const historyPath = (token: string, test: string | null) => withTest(`/q/${token}/orders`, test);

/* ---- Calculations (tests/order-history.test.ts) ---- */

const ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const KEY = /^[\w-]{16,40}$/;
const TOKEN = /^[\w-]{1,40}$/;
const isNumber = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const isText = (v: unknown): v is string => typeof v === "string";

/** A card as this version of the page draws it; one kept by an older version is asked for again. */
function isCard(v: unknown): v is GuestOrderCard {
  const c = v as Partial<GuestOrderCard> | null;
  return (
    typeof c === "object" &&
    c !== null &&
    isNumber(c.number) &&
    (ORDER_STATUSES as readonly unknown[]).includes(c.status) &&
    isText(c.delivery) &&
    isText(c.where) &&
    (c.when === null || isText(c.when)) &&
    !Number.isNaN(Date.parse(String(c.placedAt))) &&
    Array.isArray(c.items) &&
    c.items.every((i) => isText(i?.name) && isNumber(i?.quantity)) &&
    isNumber(c.paidPaise) &&
    (c.refund === null || (typeof c.refund === "object" && isNumber(c.refund.paise)))
  );
}

export const isOver = (o: KeptOrder, now: number) => now - o.at >= HISTORY_MS;
const newestFirst = (list: KeptOrder[]) => [...list].sort((a, b) => b.at - a.at).slice(0, HISTORY_MAX);

/** The kept orders still in their hours, newest first. Anything unreadable is left out. */
export function parseHistory(raw: string | null, now: number): KeptOrder[] {
  let saved: unknown;
  try {
    saved = JSON.parse(raw ?? "[]");
  } catch {
    return [];
  }
  if (!Array.isArray(saved)) return [];
  const list = (saved as (Partial<KeptOrder> | null)[]).flatMap((o): KeptOrder[] =>
    o && ID.test(String(o.id)) && KEY.test(String(o.key)) && TOKEN.test(String(o.token)) && isNumber(o.number) && isNumber(o.at)
      ? [{ id: o.id!, key: o.key!, token: o.token!, number: o.number, at: o.at, test: isText(o.test) ? o.test : null, card: isCard(o.card) ? o.card : null }]
      : [],
  );
  return newestFirst(list.filter((o) => !isOver(o, now)));
}

/** With an order just placed. Told of the same one twice (paying again finds the first order), it stays as it is. */
export const withOrder = (list: KeptOrder[], order: KeptOrder) => (list.some((o) => o.id === order.id) ? list : newestFirst([order, ...list]));

/**
 * With the server's answer about the orders `asked` for: those it no longer has go. An order's age is the server's,
 * so a phone with a wrong clock keeps it for the right time.
 */
export function withCards(list: KeptOrder[], asked: readonly KeptOrder[], answer: { now: number; orders: GuestOrderCard[] }, now: number): KeptOrder[] {
  const cards = new Map(answer.orders.map((c) => [c.id, c]));
  const ids = new Set(asked.map((o) => o.id));
  return newestFirst(
    list.flatMap((o) => {
      const card = cards.get(o.id);
      if (!card) return ids.has(o.id) ? [] : [o];
      return [{ ...o, number: card.number, card, at: now - (answer.now - Date.parse(card.placedAt)) }];
    }),
  );
}

/* ---- The phone's storage ---- */

const listeners = new Set<() => void>();

function read(): string | null {
  try {
    return localStorage.getItem(HISTORY_KEY);
  } catch {
    return null;
  }
}

function store(list: KeptOrder[]) {
  try {
    if (list.length) localStorage.setItem(HISTORY_KEY, JSON.stringify(list));
    else localStorage.removeItem(HISTORY_KEY);
  } catch {}
}
function write(list: KeptOrder[]) {
  store(list);
  for (const tell of listeners) tell();
}

let shown: { raw: string | null; list: KeptOrder[] } = { raw: null, list: [] };
/** The kept orders. The same list until something changes, as useSyncExternalStore needs. */
export function readHistory(): KeptOrder[] {
  const raw = read();
  const now = Date.now();
  if (raw !== shown.raw || shown.list.some((o) => isOver(o, now))) shown = { raw, list: parseHistory(raw, now) };
  return shown.list;
}

/** Keeps an order that was just placed in this browser. */
export const keepOrder = (o: Pick<KeptOrder, "id" | "key" | "number" | "token" | "test">) => {
  const { id, key, number, token, test } = o;
  write(withOrder(readHistory(), { id, key, number, token, test, at: Date.now(), card: null }));
};

export const saveCards = (asked: readonly KeptOrder[], answer: { now: number; orders: GuestOrderCard[] }) =>
  write(withCards(readHistory(), asked, answer, Date.now()));

/** An order's first card, from its own page, so the history has it at once. A later one is the history's to bring. */
export const keepCard = (card: GuestOrderCard) => {
  const list = readHistory();
  if (list.some((o) => o.id === card.id && !o.card)) write(list.map((o) => (o.id === card.id && !o.card ? { ...o, card } : o)));
};

/** Tells of every change, here and in other tabs, and removes each order from the phone when its hours are over. */
export function watchHistory(changed: () => void): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const tidy = () => {
    clearTimeout(timer);
    const list = readHistory();
    const raw = read();
    if (raw !== null && raw !== JSON.stringify(list)) store(list);
    const first = Math.min(...list.map((o) => o.at + HISTORY_MS));
    if (list.length) timer = setTimeout(tell, Math.max(first - Date.now(), 0) + 50);
  };
  const tell = () => {
    tidy();
    changed();
  };
  const elsewhere = (e: StorageEvent) => (e.key === HISTORY_KEY || e.key === null) && tell();
  // A phone that slept didn't run the timer.
  const back = () => !document.hidden && tell();
  listeners.add(tell);
  window.addEventListener("storage", elsewhere);
  document.addEventListener("visibilitychange", back);
  tidy();
  return () => {
    clearTimeout(timer);
    listeners.delete(tell);
    window.removeEventListener("storage", elsewhere);
    document.removeEventListener("visibilitychange", back);
  };
}
