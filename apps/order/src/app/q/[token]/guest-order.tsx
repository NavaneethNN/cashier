"use client";

import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Armchair,
  ArrowLeft,
  ChevronRight,
  Loader2,
  LockKeyhole,
  type LucideIcon,
  MessageSquareText,
  Minus,
  Phone,
  Plus,
  Store,
  UserRound,
  X,
} from "lucide-react";
import { cn } from "cn";
import { confirmQrOnlinePayment, findQrPayment, type Paid, startQrOnlineCheckout } from "@/actions/order";
import { Brand } from "@/components/brand";
import { Roll } from "@/components/roll";
import { SHEET, SheetFooter } from "@/components/sheet";
import { answer, FLIGHT_MS, glideTo } from "@/lib/motion";
import { payWithRazorpay, preloadRazorpay } from "@/lib/razorpay-checkout";
import { Button } from "@kg/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@kg/ui/dialog";
import { Input } from "@kg/ui/input";
import { NativeSelect } from "@kg/ui/native-select";
import { Textarea } from "@kg/ui/textarea";
import { formatRupees, formatRupeesShort } from "@kg/core/cash";
import { type CartLine, parseCart, reconcile, setQuantity, totals } from "@kg/qr/cart";
import type { GuestMenu } from "@kg/qr/orders";
import { cleanPhone } from "@kg/qr/phone";
import { itemLabel, lineKey } from "@kg/qr/pricing";
import { type Delivery, normalizeSeat, type SeatRow } from "@kg/qr/seats";
import { zonedClock } from "@kg/qr/show-times";
import { MenuList } from "./menu-list";
import { OrderBar } from "./order-bar";
import { SeatPicker } from "./seat-picker";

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

const NOTE = "rounded-2xl bg-amber-300/10 p-4 text-sm leading-6 font-medium text-amber-200";

const scrollHere = (el: HTMLElement | null) => el?.scrollIntoView({ block: "center" });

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
  test,
}: {
  token: string;
  screen: { name: string; rows: SeatRow[]; blocked: string[] };
  shows: Show[] | null;
  deliveries: Delivery[];
  menu: GuestMenu;
  test: string | null;
}) {
  const [cart, setCart] = useState<CartLine[]>([]);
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
                  [lineKey({ itemId: i.id, sizeId: z.id }), { name: itemLabel(i.name, z.name), pricePaise: z.pricePaise, available: i.isAvailable }] as const,
              )
            : [[i.id, { name: i.name, pricePaise: i.pricePaise, available: i.isAvailable }] as const],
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
        return router.push(r.data.path);
      }
    };
    void look();
    return () => {
      stopped = true;
    };
  }, [token, router]);
  const { count, subtotalPaise } = totals(cart, prices);
  // The last three things added that have a photo, newest first.
  const photos = [...new Set(cart.map((l) => l.itemId).reverse())]
    .flatMap((itemId) => {
      const photoId = items.find((i) => i.id === itemId)?.photoId;
      return photoId ? [{ itemId, photoId }] : [];
    })
    .slice(0, 3);
  const soldOut = cart.filter((l) => lines.get(lineKey(l))?.available === false);

  return (
    <div>
      {test && <p className={cn(NOTE, "mb-4")}>Test mode: this is a test order.</p>}
      {refund !== null && (
        // The page may reopen scrolled down the menu, where the guest was.
        <p ref={scrollHere} role="alert" className={cn(NOTE, "mb-4")} data-testid="guest-late-refund">
          {refundText(refund)}
        </p>
      )}

      <MenuList
        hero={
          <header className="guest-hero flex flex-col items-center pt-1 pb-5 text-center md:pt-12 md:pb-10">
            <Brand className="rise" screen={screen.name} />
            <h1 className="font-headline rise mt-5 text-[1.7rem] [--i:1] min-[360px]:text-[2.125rem] md:text-6xl">What are you craving?</h1>
            <p className="rise mt-2 text-balance text-foreground/80 [--i:1.5]">
              {deliveries.every((d) => d === "collect") ? "Order here and collect at the counter." : "We'll bring it to your seat."}
            </p>
          </header>
        }
        menu={menu}
        cart={cart}
        onChange={(next, feel) => {
          update(next);
          setLandMs(feel.kind === "new" ? FLIGHT_MS : 0);
          answer(feel);
        }}
      />

      <p role="status" className="sr-only">
        {count > 0 && `${count} ${count === 1 ? "item" : "items"} in your order, ${formatRupeesShort(subtotalPaise)}`}
      </p>
      {count > 0 && <OrderBar photos={photos} count={count} totalPaise={subtotalPaise} landMs={landMs} onOpen={() => setCheckout(true)} />}

      <Dialog open={checkout} onOpenChange={setCheckout}>
        <DialogContent className={cn(SHEET, "min-h-[min(32rem,92dvh)]")} showCloseButton={false}>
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
              test={test}
              onPlaced={() => {
                localStorage.removeItem(cartKey(token));
                sessionStorage.removeItem(draftKey(token));
              }}
              onClose={() => setCheckout(false)}
            />
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

/**
 * Two short steps that each fit a phone's screen: where the guest sits (or that they collect), then the order,
 * their name and Pay. Only the middle of a step ever scrolls; its title and buttons stay. The first step is
 * skipped when there is nothing to choose, or it was answered already.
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
  lines: ReadonlyMap<string, { name: string; pricePaise: number; available: boolean }>;
  onCart: (cart: CartLine[]) => void;
  total: number;
  soldOut: boolean;
  test: string | null;
  onPlaced: () => void;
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
  const [more, setMore] = useState(false);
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
  const [view, setView] = useState<"place" | "review">(choices && (askShow || !placed || (!needsSeat && draft.delivery !== "collect")) ? "place" : "review");
  const title = useRef<HTMLHeadingElement>(null);
  /** Back in the first step from the order, to change it: then there is a way back too. */
  const [changing, setChanging] = useState(false);
  const go = (to: typeof view) => {
    if (to === "place") setChanging(true);
    setView(to);
    // The button just tapped is gone: whoever listens to the page continues from the new title.
    requestAnimationFrame(() => title.current?.focus({ preventScroll: true }));
  };
  useEffect(() => {
    try {
      sessionStorage.setItem(draftKey(token), JSON.stringify({ showId, delivery, seat, notes, at: Date.now() } satisfies Draft));
    } catch {}
  }, [token, showId, delivery, seat, notes]);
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
  return (
    <form
      className="flex min-h-0 flex-1 flex-col"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!ready) return;
        setError(null);
        setStep("Opening payment…");
        localStorage.setItem(guestKey, JSON.stringify({ name: name.trim(), phone: phone.trim() }));
        const order = { token, showId: show?.id ?? null, delivery: chosen, seat, guestName: name, guestPhone: phone, notes, lines: cart, totalPaise: total };
        const of = JSON.stringify(order);
        // Also a new one after 10 minutes: the server takes no payment for a checkout opened long ago.
        if (checkout.current.of !== of || Date.now() - checkout.current.at > 10 * 60_000) checkout.current = { of, key: newKey(), at: Date.now() };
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
          onPlaced();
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
        localStorage.setItem(payingKey(token), `${idempotencyKey}|${Date.now()}`);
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
      <div className="flex shrink-0 items-start gap-3 px-5 pt-5 pb-4">
        {view === "place" && changing && placed && (
          <Button type="button" variant="ghost" className="-ml-2 size-11 rounded-full" aria-label="Back to your order" onClick={() => go("review")}>
            <ArrowLeft className="size-5" />
          </Button>
        )}
        <div className="min-w-0 flex-1">
          <DialogTitle ref={title} tabIndex={-1} className="font-headline text-[1.3125rem] outline-none min-[360px]:text-[1.625rem]">
            {view === "place" ? (toSeat.length === 0 ? "Your show" : changing ? "Change your seat" : "Where are you sitting?") : "Your order"}
          </DialogTitle>
          <DialogDescription className="mt-1.5 text-[15px] leading-snug tabular-nums">
            {view === "place"
              ? toSeat.length > 0
                ? "It's on your ticket."
                : "Pick the show you are at."
              : `${count} ${count === 1 ? "item" : "items"} · ${formatRupeesShort(total)}`}
          </DialogDescription>
        </div>
        <Button type="button" variant="ghost" className="-mt-1 -mr-2 size-11 rounded-full bg-white/7" aria-label="Close" onClick={onClose}>
          <X className="size-5" />
        </Button>
      </div>

      {view === "place" ? (
        <>
          <div className="step grid min-h-0 flex-1 content-start gap-4 overflow-y-auto overscroll-contain px-5 pb-5">
            {show && shows && shows.length > 1 && (
              <NativeSelect
                aria-label="Your show"
                className="[&>select]:h-13 [&>select]:rounded-2xl [&>select]:border-white/10 [&>select]:bg-white/6 [&>select]:px-4 [&>select]:text-base"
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
              <div role="radiogroup" aria-label="When" className="grid grid-cols-2 gap-1 rounded-full bg-white/6 p-1">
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
                        "font-display h-11 rounded-full px-2 text-[15px] font-semibold transition-colors duration-300",
                        on ? "bg-white/14 text-foreground" : "text-muted-foreground",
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
          {deliveries.includes("collect") && (
            <SheetFooter>
              <Button
                type="button"
                variant="ghost"
                className="font-display h-13 w-full rounded-full bg-white/8 text-base font-semibold hover:bg-white/12 dark:hover:bg-white/12"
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
              </Button>
            </SheetFooter>
          )}
        </>
      ) : (
        <>
          <div className="step guest-columns grid min-h-0 flex-1 content-start gap-4 overflow-y-auto overscroll-contain px-5 pb-4">
            <ul className="scroll-mt-2 divide-y divide-white/8" data-part="cart" data-testid="guest-cart">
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
                  <li key={key} className="flex items-center gap-3 py-2.5 first:pt-0">
                    <span className="min-w-0 flex-1 leading-snug">
                      <span className="font-display font-semibold">{line?.name}</span>
                      <span className={cn("block text-sm tabular-nums", gone ? "font-medium text-destructive" : "text-muted-foreground")}>
                        {gone ? "Sold out" : formatRupeesShort((line?.pricePaise ?? 0) * l.quantity)}
                      </span>
                    </span>
                    <span className="flex h-11 w-28 shrink-0 items-center justify-between rounded-full bg-white/7">
                      <Button
                        type="button"
                        variant="ghost"
                        className="h-11 w-10 rounded-full"
                        aria-label={`One less ${line?.name}`}
                        onClick={() => change(gone ? 0 : l.quantity - 1)}
                      >
                        <Minus />
                      </Button>
                      <Roll value={l.quantity} className="font-display text-center font-semibold" />
                      <Button
                        type="button"
                        variant="ghost"
                        className="h-11 w-10 rounded-full"
                        disabled={gone}
                        aria-label={`One more ${line?.name}`}
                        onClick={() => change(l.quantity + 1)}
                      >
                        <Plus />
                      </Button>
                    </span>
                  </li>
                );
              })}
            </ul>
            <div className="divide-y divide-white/8 self-start overflow-hidden rounded-3xl bg-white/5">
              <PlaceRow
                icon={needsSeat ? Armchair : Store}
                title={needsSeat ? (seat ? `Seat ${seat}` : "Pick your seat") : "Collect at the counter"}
                lines={[[screen.name, when].filter(Boolean).join(" · "), film]}
                onChange={choices ? () => go("place") : null}
              />
              <DetailRow icon={UserRound} label="Your name" part="name">
                <Input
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
              {more ? (
                <>
                  <DetailRow icon={Phone} label="Mobile (optional), only if we need to reach you">
                    <Input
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
                  <DetailRow icon={MessageSquareText} label="Note for us (optional)">
                    <Textarea
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      maxLength={200}
                      rows={1}
                      placeholder="Like no ice"
                      className={cn(PLAIN, "min-h-0 resize-none")}
                      data-testid="guest-notes"
                    />
                  </DetailRow>
                </>
              ) : (
                <button
                  type="button"
                  className="flex min-h-13 w-full items-center gap-4 px-4 text-left text-[15px] text-muted-foreground"
                  onClick={() => setMore(true)}
                  data-testid="guest-more"
                >
                  <Plus className="size-5 shrink-0" aria-hidden />
                  <span className="min-w-0 flex-1 truncate">
                    {[phone, notes]
                      .map((t) => t.trim())
                      .filter(Boolean)
                      .join(" · ") || "Add mobile or a note"}
                  </span>
                </button>
              )}
            </div>
          </div>
          <SheetFooter>
            {error && (
              <p
                role="alert"
                className="mb-3 max-h-32 overflow-y-auto rounded-2xl bg-destructive/12 px-4 py-3 text-sm leading-normal text-destructive"
                data-testid="guest-error"
              >
                {error}
              </p>
            )}
            {soldOut && !error && <p className="mb-3 text-center text-sm text-destructive">Something in your order just sold out.</p>}
            <Button
              type={todo ? "button" : "submit"}
              onClick={(e) => {
                if (todo?.part === "seat") return go("place");
                const missing = todo && e.currentTarget.form?.querySelector(`[data-part="${todo.part}"]`);
                if (!missing) return;
                glideTo(missing);
                missing.querySelector("input")?.focus({ preventScroll: true });
              }}
              className={cn(
                "press font-display h-14 w-full rounded-full border-0 text-[17px] font-semibold tabular-nums hover:bg-primary",
                todo && !pending ? "bg-white/12 text-foreground hover:bg-white/12" : "gold",
                pending && "disabled:opacity-90",
              )}
              disabled={pending || cart.length === 0}
              data-testid="guest-pay-online"
            >
              {pending && <Loader2 className="animate-spin" />} {step ?? todo?.label ?? `Pay ${formatRupeesShort(total)}${needsSeat ? ` · Seat ${seat}` : ""}`}
            </Button>
            <p className="guest-trust mt-3 flex items-center justify-center gap-1.5 text-center text-xs text-muted-foreground">
              <LockKeyhole className="size-3.5 shrink-0" aria-hidden /> UPI or card. Your order is placed once it is paid.
            </p>
          </SheetFooter>
        </>
      )}
    </form>
  );
}

/** An input that is part of a DetailRow: the row is its box. */
const PLAIN =
  "h-6 placeholder:font-normal placeholder:text-muted-foreground/70 rounded-none border-0 bg-transparent p-0 text-base leading-6 font-medium focus-visible:ring-0 md:text-base dark:bg-transparent dark:disabled:bg-transparent";

function DetailRow({ icon: Icon, label, part, children }: { icon: LucideIcon; label: string; part?: string; children: ReactNode }) {
  return (
    <label className="group flex min-h-16 cursor-text items-center gap-4 px-4 py-2.5 transition-colors duration-200 focus-within:bg-white/6" data-part={part}>
      <Icon className="size-5 shrink-0 text-muted-foreground transition-colors group-focus-within:text-(--highlight)" aria-hidden />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[13px] leading-5 text-muted-foreground transition-colors group-focus-within:text-(--highlight)">{label}</span>
        {children}
      </span>
    </label>
  );
}

/** Where the order goes, and the way back to change it (null: there is nothing to choose). */
function PlaceRow({ icon: Icon, title, lines, onChange }: { icon: LucideIcon; title: string; lines: (string | null)[]; onChange: (() => void) | null }) {
  const row = (
    <>
      <Icon className="size-5 shrink-0 text-(--highlight)" aria-hidden />
      <span className="min-w-0 flex-1">
        <span className="font-display block text-[17px] leading-6 font-semibold">{title}</span>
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
  const className = "flex min-h-16 w-full items-center gap-4 px-4 py-2.5 text-left";
  if (!onChange) return <div className={className}>{row}</div>;
  return (
    <button type="button" className={className} onClick={onChange} data-testid="guest-change-place">
      {row}
      <span className="flex items-center gap-0.5 text-[15px] font-medium text-(--highlight)">
        Change <ChevronRight className="size-4" aria-hidden />
      </span>
    </button>
  );
}
