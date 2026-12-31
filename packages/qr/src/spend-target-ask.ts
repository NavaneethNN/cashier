import "server-only";
import { db } from "@kg/db";
import { guestMenu, screenByToken } from "./orders";
import { type CartLine, type MenuPrice, priceLines } from "./pricing";
import { getQrSetting } from "./qr-setting";
import { clientIp, underLimit } from "./rate-limit";
import { type Delivery, normalizeSeat } from "./seats";
import { type GuestSpendTarget, menuPrices, planTarget } from "./spend-target";
import { asGuest, DEVICE, keptTarget, targetScope, UUID } from "./spend-target-store";
import { guestAccess } from "./test-pass";

/*
 * A guest's page asks for its spend target once the bill opens. The first answer is kept, for that
 * phone and that seat, for the show (the day without shows): taking items out never brings a nearer one.
 */

/** Asks per network in 15 minutes: a phone asks once per bill it opens. */
const ASKS_PER_NETWORK = 200;

export type AskTarget = { token: string; showId: string | null; delivery: Delivery; seat: string; device: string | null; lines: CartLine[] };

/**
 * The guest's spend target: the one kept for their phone or seat, or a new one for this cart. Null
 * when it is off, the phone can't be told apart, or the cart can't be priced (the bill shows why).
 */
export async function askSpendTarget(input: AskTarget, testPass: string | null): Promise<GuestSpendTarget | null> {
  const [setting, access] = await Promise.all([getQrSetting(), guestAccess(testPass)]);
  if (!setting.spendTarget || !setting.guestsCanOrder || setting.paused || "closed" in access) return null;
  if (!input.device || !DEVICE.test(input.device)) return null;
  if (setting.useShows ? !input.showId || !UUID.test(input.showId) : false) return null;
  const t = access.tables;
  const screen = await screenByToken(input.token);
  if (!screen) return null;
  const seat = input.delivery === "collect" ? null : normalizeSeat(screen.seatRows, input.seat);
  const where = { screenId: screen.id, scope: targetScope(setting.useShows ? input.showId : null), device: input.device, seat };
  const kept = await keptTarget(t, where);
  if (kept) return asGuest(kept);

  if (!(await underLimit(`target:${await clientIp()}`, ASKS_PER_NETWORK, 15))) return null;
  const items = (await guestMenu(t)).flatMap((c) => c.items);
  const menu = new Map<string, MenuPrice>(items.map((i) => [i.id, { name: i.name, pricePaise: i.pricePaise, isAvailable: i.isAvailable, sizes: i.sizes }]));
  let cartPaise: number;
  try {
    cartPaise = priceLines(input.lines, menu).subtotalPaise;
  } catch {
    return null;
  }
  const plan = planTarget(cartPaise, menuPrices(items));
  if (!plan) return null;
  const [made] = await db
    .insert(t.qrSpendTargets)
    .values({ ...where, cartPaise, ...plan })
    .onConflictDoNothing()
    .returning();
  // Two asks from one phone raced: the first one stays.
  const row = made ?? (await keptTarget(t, where));
  return row ? asGuest(row) : null;
}
