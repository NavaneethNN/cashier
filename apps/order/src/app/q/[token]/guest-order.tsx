"use client";

import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Armchair, ArrowLeft, ChevronRight, Loader2, LockKeyhole, type LucideIcon, Minus, NotebookPen, Phone, Plus, Store, UserRound, X } from "lucide-react";
import { cn } from "cn";
import { askQrSpendTarget, confirmQrOnlinePayment, findQrPayment, type Paid, startQrOnlineCheckout } from "@/actions/order";
import { Roll } from "@/components/roll";
import { SHEET, SheetFooter } from "@/components/sheet";
import { answer, FLIGHT_MS, glideTo } from "@/lib/motion";
import { payWithRazorpay, preloadRazorpay } from "@/lib/razorpay-checkout";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@kg/ui/dialog";
import { NativeSelect } from "@kg/ui/native-select";
import { formatRupees, formatRupeesShort } from "@kg/core/cash";
import { type CartLine, parseCart, reconcile, setQuantity, totals } from "@kg/qr/cart";
import type { GuestMenu } from "@kg/qr/orders";
import { type GuestUpsell, takeUpsell, targetKey, upsellFor } from "@kg/qr/upsell";
import { cleanPhone } from "@kg/qr/phone";
import { itemLabel, lineKey } from "@kg/qr/pricing";
import { type Delivery, normalizeSeat, type SeatRow } from "@kg/qr/seats";
import { discountFor, type GuestSpendTarget } from "@kg/qr/spend-target";
import { zonedClock } from "@kg/qr/show-times";
import { MenuHome } from "./menu-home";
import { VegMark } from "./menu-item";
import { OrderBar } from "./order-bar";
import { SeatPicker } from "./seat-picker";
import { GoalLine, SpendGoal } from "./spend-goal";
import type { Offer } from "./upsell-offer";
import { useBackClose } from "./use-back-close";

type Show = { id: string; title: string; startsAt: string; intervalAt: string | null; endsAt: string; deliveries: Delivery[] };

const cartKey = (token: string) => `qr-cart:${token}`;
const guestKey = "qr-guest";
/** A random UUID. crypto.randomUUID is missing on plain http (testing on a phone over Wi-Fi). */
function newKey(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6]! & 0x0f) | 0x40;
  b[8] = (b[8]! & 0x3f) | 0x80;
  const hex = Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
/** The online checkout that was open last, to find its order if the page closed while paying. */
const payingKey = (token: string) => `qr-paying:${token}`;

/** What was picked in an unfinished checkout: kept in this tab, so closing the sheet or reloading loses nothing. Not for the next film. */
type Draft = { showId: string | null; delivery: Delivery; seat: string; notes: string; at: number };
const draftKey = (token: string) => `qr-checkout:${token}`;
function readDraft(token: string): Partial<Draft> {
  try {
    const d = JSON.parse(sessionStorage.getItem(draftKey(token)) ?? "{}") as Partial<Draft>;
    return Date.now() - Number(d.at) < 3 * 3600_000 ? d : {};
  } catch {
    return {};
  }
}

/** A random id of this phone, for the limit on orders per phone. Null when the browser keeps nothing. */
function deviceId(): string | null {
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
/** The time, for event handlers (React's purity check takes a handler's own `Date.now()` for one during render). */
const clock = () => Date.now();
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Asks the server again when it can't be reached, for about 15 seconds: reception inside a hall comes and goes. */
async function reach<T>(ask: () => Promise<T>): Promise<T | null> {
  for (const wait of [1000, 2000, 4000, 8000, 0]) {
    try {
      return await ask();
    } catch {
      if (wait) await sleep(wait);
    }
  }
  return null;
}
const refundText = (paise: number) =>
  `Your payment of ${formatRupees(paise)} reached us too late to make the order. Please collect it back in cash at the counter and show this message.`;

type Line = { name: string; pricePaise: number; available: boolean; veg: boolean };

const NOTE = "rounded-2xl bg-amber-300/10 p-4 text-sm leading-6 font-medium text-amber-200";

const scrollHere = (el: HTMLElement | null) => el?.scrollIntoView({ block: "center" });

/** Suggestions the guest closed with "No thanks": not offered again in this tab. */
/**
 * The spend target this phone was given, kept in the tab for the cart bar (the server keeps the real one,
 * and the bill asks it again each time it opens).
 */
type KeptGoal = GuestSpendTarget & { showId: string | null };
const goalKey = (token: string) => `qr-target:${token}`;
function readGoal(token: string): KeptGoal | null {
  try {
    const v = JSON.parse(sessionStorage.getItem(goalKey(token)) ?? "null") as KeptGoal | null;
    return v && typeof v.id === "string" && typeof v.targetPaise === "number" && typeof v.rewardPaise === "number" ? v : null;
  } catch {
    return null;
  }
}
/** The target that can take money off now: kept for this show, and not used by an order yet. */
const liveGoal = (goal: KeptGoal | null, showId: string | null) => (goal && !goal.used && goal.showId === showId ? goal : null);

const closedKey = (token: string) => `qr-upsell-closed:${token}`;
function readClosed(token: string): Set<string> {
  try {
    const list: unknown = JSON.parse(sessionStorage.getItem(closedKey(token)) ?? "[]");
    return new Set(Array.isArray(list) ? list.filter((x): x is string => typeof x === "string") : []);
  } catch {
    return new Set();
  }
}

/**
 * The guest's menu, cart and checkout. The cart and their name stay on the phone. `test`: the staff's pass for a test order.
 * Top to bottom: notices, header (screen; later the show line, 8, and a Tamil/English switch, 9), menu
 * (MenuList, whose comment lists the ideas that go above and inside it), and the cart bar at the bottom.
 */
export function GuestOrder({
  token,
  screen,
  shows,
  deliveries,
  menu,
  upsells = [],
  spendTarget = false,
  test,
}: {
  token: string;
  screen: { name: string; rows: SeatRow[]; blocked: string[] };
  shows: Show[] | null;
  deliveries: Delivery[];
  menu: GuestMenu;
  /** Admin → Upsell's rules on items on the menu now. */
  upsells?: GuestUpsell[];
  /** Admin → Upsell → Spend target is on. */
  spendTarget?: boolean;
  test: string | null;
}) {
  const [cart, setCart] = useState<CartLine[]>([]);
  const [goal, setGoal] = useState<KeptGoal | null>(null);
  useEffect(() => {
    // Read once the page is in the browser.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (spendTarget) setGoal(readGoal(token));
  }, [token, spendTarget]);
  const keepGoal = useCallback(
    (next: KeptGoal | null) => {
      setGoal(next);
      try {
        if (next) sessionStorage.setItem(goalKey(token), JSON.stringify(next));
        else sessionStorage.removeItem(goalKey(token));
      } catch {}
    },
    [token],
  );
  const [checkout, setCheckout] = useState(false);
  const [landMs, setLandMs] = useState(0);
  const [refund, setRefund] = useState<number | null>(null);
  const items = useMemo(() => menu.flatMap((c) => c.items), [menu]);
  // Each thing that can be in the cart: an item, or an item in a size.
  const lines = useMemo(
    () =>
      new Map(
        items.flatMap((i) =>
          i.sizes.length
            ? i.sizes.map(
                (z) =>
                  [
                    lineKey({ itemId: i.id, sizeId: z.id }),
                    { name: itemLabel(i.name, z.name), pricePaise: z.pricePaise, available: i.isAvailable, veg: i.isVeg },
                  ] as const,
              )
            : [[i.id, { name: i.name, pricePaise: i.pricePaise, available: i.isAvailable, veg: i.isVeg }] as const],
        ),
      ),
    [items],
  );
  const prices = useMemo(() => new Map([...lines].map(([key, l]) => [key, l.pricePaise])), [lines]);

  useEffect(() => {
    const saved = reconcile(parseCart(localStorage.getItem(cartKey(token))), new Set(lines.keys()));
    // Loading the saved cart once the page is in the browser.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setCart(saved);
  }, [token, lines]);
  const update = (next: CartLine[]) => {
    setCart(next);
    localStorage.setItem(cartKey(token), JSON.stringify(next));
  };
  // Back after the page closed while paying: if the payment went through, go to its order.
  const router = useRouter();
  useEffect(() => {
    const saved = localStorage.getItem(payingKey(token));
    const [idempotencyKey, at] = (saved ?? "").split("|");
    if (!idempotencyKey) return;
    if (!(Date.now() - Number(at) < 3 * 24 * 3600_000)) return localStorage.removeItem(payingKey(token));
    let stopped = false;
    const look = async () => {
      // A payment just made may still be on its way from the bank: asked a few times. Later, once each time the page opens.
      const times = Date.now() - Number(at) < 15 * 60_000 ? 6 : 1;
      for (let n = 0; n < times; n++) {
        if (n > 0) await sleep(11_000);
        if (stopped || localStorage.getItem(payingKey(token)) !== saved) return;
        const r = await findQrPayment({ idempotencyKey }).catch(() => null);
        if (!r?.ok || !r.data) continue;
        if (stopped || localStorage.getItem(payingKey(token)) !== saved) return;
        localStorage.removeItem(payingKey(token));
        if (r.data.kind === "refund") return setRefund(r.data.amountPaise);
        localStorage.removeItem(cartKey(token));
        // The order may have used the spend target: the bill asks again next time.
        sessionStorage.removeItem(goalKey(token));
        return router.push(r.data.path);
      }
    };
    void look();
    return () => {
      stopped = true;
    };
  }, [token, router]);
  // The premium suggestion under an item just added (Admin → Upsell). Prices stay the menu's: the server prices the order.
  const [offer, setOffer] = useState<Offer | null>(null);
  const closed = useRef<Set<string> | null>(null);
  const closedNow = () => (closed.current ??= readClosed(token));
  const offerGone = useCallback(() => setOffer(null), []);
  const changed = (next: CartLine[], place?: Offer["place"]) => {
    const before = new Set(cart.map(lineKey));
    const added = next.map(lineKey).filter((key) => !before.has(key));
    if (added.length === 1 && place && upsells.length > 0) {
      const rule = upsellFor(upsells, added[0]!, next, (key) => lines.get(key)?.available === true, closedNow());
      if (rule) return setOffer({ rule, fromKey: added[0]!, place, taken: false });
    }
    if (!offer || offer.taken) return;
    // Something else was added, the line went, or the guest added the suggestion by themselves.
    if (added.length > 0 || !next.some((l) => lineKey(l) === offer.fromKey) || next.some((l) => lineKey(l) === targetKey(offer.rule))) setOffer(null);
  };
  const onOffer = offer && {
    take: () => {
      update(takeUpsell(cart, offer.fromKey, offer.rule));
      answer({ kind: "more" });
      setOffer({ ...offer, taken: true });
    },
    close: () => {
      const list = closedNow();
      list.add(offer.rule.id);
      try {
        sessionStorage.setItem(closedKey(token), JSON.stringify([...list]));
      } catch {}
      setOffer(null);
    },
    gone: offerGone,
  };
  const { count, subtotalPaise } = totals(cart, prices);
  // The last three things added that have a photo, newest first.
  const photos = [...new Set(cart.map((l) => l.itemId).reverse())]
    .flatMap((itemId) => {
      const photoId = items.find((i) => i.id === itemId)?.photoId;
      return photoId ? [{ itemId, photoId }] : [];
    })
    .slice(0, 3);
  const soldOut = cart.filter((l) => lines.get(lineKey(l))?.available === false);
  // Over the cart bar once the guest has seen their target, while it can still take money off.
  const barGoal = spendTarget && !checkout ? liveGoal(goal, goal?.showId ?? null) : null;

  useBackClose(checkout, () => setCheckout(false));
  const collectOnly = deliveries.every((d) => d === "collect");
  const film = shows?.[0];
  const line = film
    ? `${film.title}, ${zonedClock(new Date(film.startsAt))}`
    : collectOnly
      ? "Order here, collect at the counter"
      : "Snacks brought to your seat";

  return (
    <div>
      {(test || refund !== null) && (
        <div className="space-y-2 px-4 pt-3">
          {test && <p className={NOTE}>Test mode: this is a test order.</p>}
          {refund !== null && (
            // The page may reopen scrolled down the menu, where the guest was.
            <p ref={scrollHere} role="alert" className={NOTE} data-testid="guest-late-refund">
              {refundText(refund)}
            </p>
          )}
        </div>
      )}

      <MenuHome
        screen={screen.name}
        line={line}
        menu={menu}
        cart={cart}
        offer={offer}
        onOffer={onOffer ?? undefined}
        barLine={barGoal !== null}
        onChange={(next, feel, place) => {
          changed(next, place);
          update(next);
          // Landing in an item's sheet, it isn't the cart bar's numbers that wait for it.
          setLandMs(feel.kind === "new" && !feel.to ? FLIGHT_MS : 0);
          answer(feel);
        }}
      />

      <p role="status" className="sr-only">
        {count > 0 && `${count} ${count === 1 ? "item" : "items"} in your order, ${formatRupeesShort(subtotalPaise)}`}
      </p>
      {count > 0 && (
        <OrderBar
          photos={photos}
          count={count}
          totalPaise={subtotalPaise}
          landMs={landMs}
          onOpen={() => setCheckout(true)}
          above={barGoal && <GoalLine target={barGoal} totalPaise={subtotalPaise} />}
        />
      )}

      <Dialog open={checkout} onOpenChange={setCheckout}>
        <DialogContent className={PAGE} showCloseButton={false}>
          {checkout && (
            <Checkout
              token={token}
              screen={screen}
              shows={shows}
              allDeliveries={deliveries}
              cart={cart}
              lines={lines}
              onCart={update}
              total={subtotalPaise}
              soldOut={soldOut.length > 0}
              spendTarget={spendTarget}
              goal={goal}
              onGoal={keepGoal}
              test={test}
              onPlaced={(usedGoal) => {
                localStorage.removeItem(cartKey(token));
                sessionStorage.removeItem(draftKey(token));
                if (usedGoal && goal) keepGoal({ ...goal, used: true });
              }}
              onClose={() => setCheckout(false)}
            />
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

/** The cart and checkout: a page of its own over the menu on a phone, a window on anything wider. */
const PAGE = "guest-page flex max-h-[92dvh] flex-col gap-0 overflow-hidden rounded-3xl bg-background p-0 text-base ring-white/10 sm:max-w-lg";

/**
 * The cart, laid out like the delivery apps' checkout: what is in it (with − and +), where it goes, who it is
 * for, the bill, and Pay at the bottom. The seat is picked in a sheet over it, which opens by itself when
 * nothing is chosen yet. Only the middle scrolls; the title and Pay stay.
 */
function Checkout({
  token,
  screen,
  shows,
  allDeliveries,
  cart,
  lines,
  onCart,
  total,
  soldOut,
  spendTarget,
  goal,
  onGoal,
  test,
  onPlaced,
  onClose,
}: {
  token: string;
  screen: { name: string; rows: SeatRow[]; blocked: string[] };
  /** Null while show times aren't used. */
  shows: Show[] | null;
  allDeliveries: Delivery[];
  cart: CartLine[];
  lines: ReadonlyMap<string, Line>;
  onCart: (cart: CartLine[]) => void;
  total: number;
  soldOut: boolean;
  spendTarget: boolean;
  goal: KeptGoal | null;
  onGoal: (goal: KeptGoal | null) => void;
  test: string | null;
  /** `usedGoal`: the order had the spend target's money off. */
  onPlaced: (usedGoal: boolean) => void;
  onClose: () => void;
}) {
  const router = useRouter();
  // The sheet only opens in the browser, so what this tab kept can be read at once.
  const [draft] = useState(() => readDraft(token));
  const [showId, setShowId] = useState(draft.showId ?? shows?.[0]?.id ?? null);
  const show = shows?.find((s) => s.id === showId) ?? shows?.[0] ?? null;
  const deliveries = show?.deliveries ?? allDeliveries;
  const [delivery, setDelivery] = useState<Delivery>(draft.delivery ?? deliveries[0]!);
  const [seat, setSeat] = useState(() => {
    const kept = normalizeSeat(screen.rows, String(draft.seat ?? ""));
    return kept && !screen.blocked.includes(kept) ? kept : "";
  });
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [notes, setNotes] = useState(String(draft.notes ?? ""));
  const [error, setError] = useState<string | null>(null);
  /** What the guest is waiting for, shown on the button. */
  const [step, setStep] = useState<string | null>(null);
  const pending = step !== null;
  // One key per checkout: a second tap or a retry returns the same order. A changed order is a new checkout.
  const checkout = useRef({ of: "", key: "", at: 0 });

  useEffect(() => {
    preloadRazorpay();
    try {
      const saved = JSON.parse(localStorage.getItem(guestKey) ?? "{}") as { name?: string; phone?: string };
      // Filling in the name and number saved on this phone last time.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (typeof saved.name === "string") setName(saved.name);
      if (typeof saved.phone === "string") setPhone(saved.phone);
    } catch {}
  }, []);

  const chosen = deliveries.includes(delivery) ? delivery : deliveries[0]!;
  const needsSeat = chosen !== "collect";
  /** The ways that need a seat: now, or at the interval. */
  const toSeat = deliveries.filter((d) => d !== "collect");
  const choices = toSeat.length > 0 || (shows?.length ?? 0) > 1;
  const placed = !needsSeat || seat !== "";
  /** Several shows, and none picked yet (or the one picked is over): never guessed. */
  const askShow = (shows?.length ?? 0) > 1 && !shows!.some((x) => x.id === draft.showId);
  /** The sheet to pick the seat (or the show, or to collect instead). */
  const [placing, setPlacing] = useState(false);
  const [askFirst] = useState(choices && (askShow || !placed || (!needsSeat && draft.delivery !== "collect")));
  // Opened once the cart is up, so the phone's Back closes this sheet first and then the cart.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => setPlacing(askFirst), [askFirst]);
  useBackClose(placing, () => setPlacing(false));
  const go = (to: "place" | "review") => setPlacing(to === "place");
  useEffect(() => {
    try {
      sessionStorage.setItem(draftKey(token), JSON.stringify({ showId, delivery, seat, notes, at: Date.now() } satisfies Draft));
    } catch {}
  }, [token, showId, delivery, seat, notes]);
  // The spend target: asked once the bill opens with a place to send it to (so it is kept for that seat).
  // The server answers with the target this phone or seat already has, so taking items out changes nothing.
  const showNow = show?.id ?? null;
  // Asked once per place, and again after a refused checkout (a price, or the target, may have changed); not on each change to the cart.
  const askedFor = useRef("");
  useEffect(() => {
    const ask = `${showNow}|${chosen}|${seat}|${error ?? ""}`;
    if (!spendTarget || !placed || placing || cart.length === 0 || askedFor.current === ask) return;
    askedFor.current = ask;
    askQrSpendTarget({ token, showId: showNow, delivery: chosen, seat, device: deviceId(), lines: cart, test })
      .then((r) => {
        if (r.ok) onGoal(r.data ? { ...r.data, showId: showNow } : null);
      })
      .catch(() => {});
  }, [spendTarget, placed, placing, token, showNow, chosen, seat, test, onGoal, error, cart]);
  const live = spendTarget ? liveGoal(goal, showNow) : null;
  const discount = discountFor(live, total);
  const toPay = total - discount;
  const goalId = discount > 0 && live ? live.id : null;
  const ready = !pending && !soldOut && cart.length > 0 && name.trim() !== "" && (!needsSeat || seat !== "");
  /** What is still missing. Until it is there the button says so, and goes to it instead of paying. */
  const todo = soldOut
    ? { part: "cart", label: "Remove what sold out" }
    : needsSeat && !seat
      ? { part: "seat", label: "Pick your seat" }
      : !name.trim()
        ? { part: "name", label: "Add your name" }
        : null;

  const count = cart.reduce((n, l) => n + l.quantity, 0);
  const interval = show?.intervalAt ? zonedClock(new Date(show.intervalAt)) : null;
  const when = chosen === "interval" ? `At the interval${interval ? `, ${interval}` : ""}` : null;
  const film = show ? `${show.title}, ${zonedClock(new Date(show.startsAt))}` : null;
  const canCollect = deliveries.includes("collect");
  return (
    <form
      className="flex min-h-0 flex-1 flex-col"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!ready) return;
        setError(null);
        setStep("Opening payment…");
        localStorage.setItem(guestKey, JSON.stringify({ name: name.trim(), phone: phone.trim() }));
        const order = {
          token,
          showId: show?.id ?? null,
          delivery: chosen,
          seat,
          guestName: name,
          guestPhone: phone,
          notes,
          lines: cart,
          totalPaise: toPay,
          spendTargetId: goalId,
        };
        const of = JSON.stringify(order);
        // Also a new one after 10 minutes: the server takes no payment for a checkout opened long ago.
        if (checkout.current.of !== of || clock() - checkout.current.at > 10 * 60_000) checkout.current = { of, key: newKey(), at: clock() };
        const idempotencyKey = checkout.current.key;
        const [last] = (localStorage.getItem(payingKey(token)) ?? "").split("|");
        const input = { ...order, idempotencyKey, previousKey: last && last !== idempotencyKey ? last : null, device: deviceId(), test };
        const forget = () => (checkout.current = { of: "", key: "", at: 0 });
        const fail = (message: string) => {
          setStep(null);
          setError(message);
        };
        const offline = "Couldn't reach us. Check your connection and try again.";
        /** The payment went through: to the order, or how to get the money back. */
        const settled = (done: Paid) => {
          localStorage.removeItem(payingKey(token));
          if (done.kind === "refund") {
            forget();
            return fail(refundText(done.amountPaise));
          }
          setStep("Order placed!");
          onPlaced(discount > 0);
          router.push(done.path);
        };
        const start = await startQrOnlineCheckout(input).catch(() => null);
        if (!start) return fail(offline);
        if (!start.ok || !start.data) {
          // Refused: a price or the menu may have changed, so it is loaded again. Nothing was paid with this checkout.
          forget();
          router.refresh();
          return fail(start.ok ? offline : start.error);
        }
        if (start.data.kind !== "pay") return settled(start.data);
        // Kept until the order is there, so it is found even if this page closes while paying.
        localStorage.setItem(payingKey(token), `${idempotencyKey}|${clock()}`);
        /** Money may have left the guest's account without this page hearing of it. */
        const late = async (message: string) => {
          setStep("Checking your payment…");
          const found = await reach(() => findQrPayment({ idempotencyKey }));
          return found?.ok && found.data ? settled(found.data) : fail(message);
        };
        let paid: Awaited<ReturnType<typeof payWithRazorpay>>;
        try {
          paid = await payWithRazorpay({
            keyId: start.data.keyId,
            razorpayOrderId: start.data.razorpayOrderId,
            amountPaise: start.data.amountPaise,
            payee: "KG Cinemas",
            description: needsSeat ? `Food order · Seat ${seat}` : "Food order · Collect at the counter",
            name: name.trim(),
            phone: cleanPhone(phone) || undefined,
          });
        } catch (err) {
          return fail(err instanceof Error ? err.message : offline);
        }
        if (!paid) return late("Payment cancelled. Your order isn't placed yet.");
        setStep("Placing your order…");
        const signed = paid;
        const done = await reach(() => confirmQrOnlinePayment(signed));
        if (done?.ok && done.data) return settled(done.data);
        await late(done && !done.ok ? done.error : "We couldn't confirm the payment yet. If money left your account, show this screen at the counter.");
      }}
    >
      <header className="relative flex shrink-0 items-center gap-2 px-2 py-2">
        <span className="seam absolute inset-x-6 bottom-0" aria-hidden />
        <button type="button" className="flex size-11 shrink-0 items-center justify-center rounded-full" aria-label="Back to the menu" onClick={onClose}>
          <ArrowLeft className="size-5" />
        </button>
        <div className="min-w-0 flex-1">
          <DialogTitle className="font-headline truncate text-lg">Your cart</DialogTitle>
          <DialogDescription className="truncate text-[13px] text-muted-foreground tabular-nums">
            KG Cinemas · {screen.name} · {count} {count === 1 ? "item" : "items"}
          </DialogDescription>
        </div>
      </header>

      <div className="min-h-0 flex-1 space-y-3.5 overflow-y-auto overscroll-contain px-3.5 py-4">
        <section className="rounded-2xl bg-card px-4 pt-1.5 pb-1" data-part="cart">
          <ul data-testid="guest-cart">
            {cart.map((l) => {
              const key = lineKey(l);
              const line = lines.get(key);
              const gone = line?.available === false;
              const change = (quantity: number) => {
                const next = setQuantity(cart, key, quantity);
                onCart(next);
                if (next.length === 0) onClose();
              };
              return (
                <li key={key} className="flex items-start gap-3 py-3">
                  <VegMark veg={line?.veg ?? true} className="mt-1" />
                  <span className="min-w-0 flex-1 leading-snug">
                    <span className="font-display block font-bold">{line?.name}</span>
                    <span className={cn("block text-sm tabular-nums", gone ? "font-semibold text-destructive" : "text-muted-foreground")}>
                      {gone ? "Sold out, please remove" : formatRupeesShort(line?.pricePaise ?? 0)}
                    </span>
                  </span>
                  <span className="raised flex h-9 w-[5.75rem] shrink-0 items-center justify-between rounded-lg text-(--highlight)">
                    <button
                      type="button"
                      className="flex h-full w-8 items-center justify-center"
                      aria-label={`One less ${line?.name}`}
                      onClick={() => change(gone ? 0 : l.quantity - 1)}
                    >
                      <Minus className="size-4" strokeWidth={3} />
                    </button>
                    <Roll value={l.quantity} className="font-display text-center font-extrabold" />
                    <button
                      type="button"
                      className="flex h-full w-8 items-center justify-center disabled:opacity-40"
                      disabled={gone}
                      aria-label={`One more ${line?.name}`}
                      onClick={() => change(l.quantity + 1)}
                    >
                      <Plus className="size-4" strokeWidth={3} />
                    </button>
                  </span>
                  <span className="font-display w-16 shrink-0 pt-1.5 text-right font-semibold tabular-nums">
                    {formatRupeesShort((line?.pricePaise ?? 0) * l.quantity)}
                  </span>
                </li>
              );
            })}
          </ul>
          <div className="dashed flex border-t">
            <button type="button" className="flex min-h-12 flex-1 items-center gap-2 text-[15px] font-bold text-(--highlight)" onClick={onClose}>
              <Plus className="size-4" strokeWidth={3} /> Add more items
            </button>
          </div>
          <label className="dashed flex min-h-12 items-center gap-3 border-t py-2" data-part="notes">
            <NotebookPen className="size-[18px] shrink-0 text-muted-foreground" aria-hidden />
            <input
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              maxLength={200}
              placeholder="Add a note for us, like no ice"
              aria-label="Note for us (optional)"
              className="min-w-0 flex-1 bg-transparent text-[15px] outline-none placeholder:text-muted-foreground"
              data-testid="guest-notes"
            />
          </label>
        </section>

        {live && <SpendGoal target={live} totalPaise={total} onMore={onClose} />}

        <section className="overflow-hidden rounded-2xl bg-card">
          {toSeat.length > 0 && canCollect && (
            <div role="radiogroup" aria-label="How you get it" className="m-2 grid grid-cols-2 gap-1 rounded-xl bg-white/5 p-1">
              {(
                [
                  ["seat", "To my seat", Armchair],
                  ["collect", "I'll collect", Store],
                ] as const
              ).map(([key, label, Icon]) => {
                const on = key === "seat" ? needsSeat : !needsSeat;
                return (
                  <button
                    key={key}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    onClick={() => {
                      if (key === "collect") return setDelivery("collect");
                      if (!needsSeat) setDelivery(toSeat[0]!);
                      if (!seat) go("place");
                    }}
                    className={cn(
                      "font-display flex h-10 items-center justify-center gap-2 rounded-lg text-[15px] font-bold transition-colors duration-300",
                      on ? "raised text-(--highlight)" : "text-muted-foreground",
                    )}
                    data-testid={`guest-way-${key}`}
                  >
                    <Icon className="size-4" aria-hidden /> {label}
                  </button>
                );
              })}
            </div>
          )}
          <PlaceRow
            icon={needsSeat ? Armchair : Store}
            title={needsSeat ? (seat ? `Seat ${seat}` : "Pick your seat") : "Collect at the counter"}
            lines={[[screen.name, when].filter(Boolean).join(" · "), film, !needsSeat ? "We'll call your order number when it's ready." : null]}
            onChange={choices ? () => go("place") : null}
            missing={needsSeat && !seat}
          />
        </section>

        <section className="divide-y divide-white/8 overflow-hidden rounded-2xl bg-card">
          <DetailRow icon={UserRound} label="Your name" part="name">
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={60}
              autoComplete="given-name"
              enterKeyHint="done"
              placeholder="Who is it for?"
              className={PLAIN}
              data-testid="guest-name"
            />
          </DetailRow>
          <DetailRow icon={Phone} label="Mobile (optional), only if we need to reach you">
            <input
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              maxLength={20}
              inputMode="tel"
              placeholder="Add a number"
              autoComplete="tel"
              className={PLAIN}
              data-testid="guest-phone"
            />
          </DetailRow>
        </section>

        <section className="rounded-2xl bg-card px-4 py-4" aria-labelledby="guest-bill">
          <h3 id="guest-bill" className="font-display font-extrabold">
            Bill details
          </h3>
          <p className="mt-2.5 flex justify-between text-[15px] text-foreground/85 tabular-nums">
            <span>Item total</span>
            <span>{formatRupees(total)}</span>
          </p>
          {discount > 0 && (
            <p className="mt-2 flex justify-between text-[15px] text-(--highlight) tabular-nums" data-testid="guest-bill-discount">
              <span>Spend target reward</span>
              <span>−{formatRupees(discount)}</span>
            </p>
          )}
          <p className="dashed font-display mt-3 flex justify-between border-t pt-3 text-[17px] font-extrabold tabular-nums">
            <span>To pay</span>
            <span>{formatRupees(toPay)}</span>
          </p>
        </section>

        <p className="flex items-center justify-center gap-1.5 px-4 pb-2 text-center text-xs text-muted-foreground">
          <LockKeyhole className="size-3.5 shrink-0" aria-hidden /> UPI or card. Your order is placed once it is paid.
        </p>
      </div>

      <SheetFooter>
        {error && (
          <p
            role="alert"
            className="mb-3 max-h-32 overflow-y-auto rounded-xl bg-destructive/12 px-4 py-3 text-sm leading-normal text-destructive"
            data-testid="guest-error"
          >
            {error}
          </p>
        )}
        {soldOut && !error && <p className="mb-3 text-center text-sm text-destructive">Something in your cart just sold out.</p>}
        <div className="flex items-center gap-3">
          <span className="shrink-0 leading-tight">
            <span className="font-display block text-lg font-extrabold tabular-nums">{formatRupeesShort(toPay)}</span>
            <span className="block text-[11px] font-bold tracking-wider text-muted-foreground uppercase">To pay</span>
          </span>
          <button
            type={todo ? "button" : "submit"}
            onClick={(e) => {
              if (todo?.part === "seat") return go("place");
              const missing = todo && e.currentTarget.form?.querySelector(`[data-part="${todo.part}"]`);
              if (!missing) return;
              glideTo(missing);
              missing.querySelector("input")?.focus({ preventScroll: true });
            }}
            className={cn(
              "press font-display flex h-14 min-w-0 flex-1 items-center justify-center gap-2 rounded-2xl text-[17px] font-extrabold tabular-nums disabled:opacity-90",
              todo && !pending ? "raised text-(--highlight)" : "gold",
            )}
            disabled={pending || cart.length === 0}
            data-testid="guest-pay-online"
          >
            {pending && <Loader2 className="size-5 animate-spin" />}
            <span className="truncate">{step ?? todo?.label ?? `Pay ${formatRupeesShort(toPay)}${needsSeat ? ` · Seat ${seat}` : ""}`}</span>
            {!pending && !todo && <ChevronRight className="size-5 shrink-0" strokeWidth={2.75} />}
          </button>
        </div>
      </SheetFooter>

      <Dialog open={placing} onOpenChange={(o) => !o && go("review")}>
        <DialogContent className={cn(SHEET, "min-h-[min(30rem,88dvh)]")} showCloseButton={false}>
          <div className="flex shrink-0 items-start gap-3 px-5 pt-5 pb-4">
            <div className="min-w-0 flex-1">
              <DialogTitle className="font-headline text-[1.375rem]">{toSeat.length === 0 ? "Your show" : "Where are you sitting?"}</DialogTitle>
              <DialogDescription className="mt-1 text-[15px]">{toSeat.length > 0 ? "It's on your ticket." : "Pick the show you are at."}</DialogDescription>
            </div>
            <button
              type="button"
              className="-mr-2 flex size-10 items-center justify-center rounded-full bg-white/7"
              aria-label="Close"
              onClick={() => go("review")}
            >
              <X className="size-5" />
            </button>
          </div>
          <div className="step grid min-h-0 flex-1 content-start gap-4 overflow-y-auto overscroll-contain px-5 pb-5">
            {show && shows && shows.length > 1 && (
              <NativeSelect
                aria-label="Your show"
                className="[&>select]:h-13 [&>select]:rounded-xl [&>select]:border-white/10 [&>select]:bg-white/6 [&>select]:px-4 [&>select]:text-base"
                value={show.id}
                onChange={(e) => setShowId(e.target.value)}
              >
                {shows.map((s) => (
                  <option key={s.id} value={s.id}>
                    {zonedClock(new Date(s.startsAt))} · {s.title}
                  </option>
                ))}
              </NativeSelect>
            )}
            {toSeat.length > 1 && (
              <div role="radiogroup" aria-label="When" className="grid grid-cols-2 gap-1 rounded-xl bg-white/6 p-1">
                {toSeat.map((d) => {
                  const on = d === (needsSeat ? chosen : toSeat[0]);
                  return (
                    <button
                      key={d}
                      type="button"
                      role="radio"
                      aria-checked={on}
                      onClick={() => setDelivery(d)}
                      className={cn(
                        "font-display h-11 rounded-lg px-2 text-[15px] font-bold transition-colors duration-300",
                        on ? "raised text-(--highlight)" : "text-muted-foreground",
                      )}
                      data-testid={`guest-delivery-${d}`}
                    >
                      {d === "seat" ? "Bring it now" : interval ? `Interval, ${interval}` : "At the interval"}
                    </button>
                  );
                })}
              </div>
            )}
            {toSeat.length > 0 && (
              <SeatPicker
                rows={screen.rows}
                blocked={screen.blocked}
                value={seat}
                onPick={(picked) => {
                  if (!needsSeat) setDelivery(toSeat[0]!);
                  setSeat(picked);
                  // A moment to see it marked.
                  setTimeout(() => go("review"), 260);
                }}
              />
            )}
          </div>
          {canCollect && (
            <SheetFooter>
              <button
                type="button"
                className="raised press font-display flex h-13 w-full items-center justify-center gap-2 rounded-xl text-base font-bold"
                onClick={() => {
                  setDelivery("collect");
                  go("review");
                }}
                data-testid="guest-delivery-collect"
              >
                {toSeat.length > 0 ? (
                  <>
                    <Store className="size-5 text-(--highlight)" /> I&apos;ll collect at the counter
                  </>
                ) : (
                  "Continue"
                )}
              </button>
            </SheetFooter>
          )}
        </DialogContent>
      </Dialog>
    </form>
  );
}

/** An input that is part of a DetailRow: the row is its box. */
const PLAIN = "block h-6 w-full bg-transparent p-0 text-base leading-6 font-semibold outline-none placeholder:font-normal placeholder:text-muted-foreground/70";

function DetailRow({ icon: Icon, label, part, children }: { icon: LucideIcon; label: string; part?: string; children: ReactNode }) {
  return (
    <label className="group flex min-h-16 cursor-text items-center gap-4 px-4 py-2.5 transition-colors duration-200 focus-within:bg-white/4" data-part={part}>
      <Icon className="size-5 shrink-0 text-muted-foreground transition-colors group-focus-within:text-(--highlight)" aria-hidden />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[13px] leading-5 text-muted-foreground transition-colors group-focus-within:text-(--highlight)">{label}</span>
        {children}
      </span>
    </label>
  );
}

/** Where the order goes, and the way to change it (null: there is nothing to choose). `missing`: no seat yet. */
function PlaceRow({
  icon: Icon,
  title,
  lines,
  onChange,
  missing,
}: {
  icon: LucideIcon;
  title: string;
  lines: (string | null)[];
  onChange: (() => void) | null;
  missing?: boolean;
}) {
  const row = (
    <>
      <span className={cn("flex size-10 shrink-0 items-center justify-center rounded-xl", missing ? "gold" : "bg-white/6 text-(--highlight)")}>
        <Icon className="size-5" aria-hidden />
      </span>
      <span className="min-w-0 flex-1">
        <span className="font-display block text-[17px] leading-6 font-extrabold">{title}</span>
        {lines.map(
          (line) =>
            line && (
              <span key={line} className="block text-[13px] leading-5 text-muted-foreground">
                {line}
              </span>
            ),
        )}
      </span>
    </>
  );
  const className = "flex min-h-18 w-full items-center gap-3.5 px-4 py-3 text-left";
  if (!onChange) return <div className={className}>{row}</div>;
  return (
    <button type="button" className={className} onClick={onChange} data-part="seat" data-testid="guest-change-place">
      {row}
      <span className="flex items-center gap-0.5 text-[15px] font-bold text-(--highlight)">
        {missing ? "Pick" : "Change"} <ChevronRight className="size-4" aria-hidden />
      </span>
    </button>
  );
}
