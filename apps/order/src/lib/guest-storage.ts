import type { Delivery } from "@kg/qr/seats";

/*
 * What the guest's phone keeps between visits: the cart and their name in localStorage, an unfinished checkout
 * and the suggestions they closed in sessionStorage (this tab only). Every reader survives a browser that keeps nothing.
 */

export const cartKey = (token: string) => `qr-cart:${token}`;
export const guestKey = "qr-guest";
/** The online checkout that was open last, to find its order if the page closed while paying. */
export const payingKey = (token: string) => `qr-paying:${token}`;

/** A random UUID. crypto.randomUUID is missing on plain http (testing on a phone over Wi-Fi). */
export function newKey(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6]! & 0x0f) | 0x40;
  b[8] = (b[8]! & 0x3f) | 0x80;
  const hex = Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** What was picked in an unfinished checkout: kept in this tab, so closing the sheet or reloading loses nothing. Not for the next film. */
export type Draft = { showId: string | null; delivery: Delivery; seat: string; notes: string; at: number };
export const draftKey = (token: string) => `qr-checkout:${token}`;
export function readDraft(token: string): Partial<Draft> {
  try {
    const d = JSON.parse(sessionStorage.getItem(draftKey(token)) ?? "{}") as Partial<Draft>;
    return Date.now() - Number(d.at) < 3 * 3600_000 ? d : {};
  } catch {
    return {};
  }
}

/** A random id of this phone, for the limit on orders per phone. Null when the browser keeps nothing. */
export function deviceId(): string | null {
  try {
    const saved = localStorage.getItem("qr-device");
    if (saved) return saved;
    const id = newKey();
    localStorage.setItem("qr-device", id);
    return id;
  } catch {
    return null;
  }
}

/** Suggestions the guest closed with "No thanks": not offered again in this tab. */
export const closedKey = (token: string) => `qr-upsell-closed:${token}`;
export function readClosed(token: string): Set<string> {
  try {
    const list: unknown = JSON.parse(sessionStorage.getItem(closedKey(token)) ?? "[]");
    return new Set(Array.isArray(list) ? list.filter((x): x is string => typeof x === "string") : []);
  } catch {
    return new Set();
  }
}
