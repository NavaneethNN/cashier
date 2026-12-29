"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ChevronRight, Loader2, Minus, Plus, ShoppingBag } from "lucide-react";
import { cn } from "cn";
import { confirmQrOnlinePayment, findQrPayment, type Paid, startQrOnlineCheckout } from "@/actions/order";
import { payWithRazorpay } from "@/lib/razorpay-checkout";
import { Field } from "@kg/ui/field";
import { Button } from "@kg/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@kg/ui/dialog";
import { Input } from "@kg/ui/input";
import { NativeSelect } from "@kg/ui/native-select";
import { Textarea } from "@kg/ui/textarea";
import { formatRupees } from "@kg/core/cash";
import { type CartLine, parseCart, reconcile, setQuantity, totals } from "@kg/qr/cart";
import type { GuestMenu } from "@kg/qr/orders";
import { itemLabel, lineKey } from "@kg/qr/pricing";
import { DELIVERY_LABEL, type Delivery, type SeatRow } from "@kg/qr/seats";
import { zonedClock } from "@kg/qr/show-times";
import { MenuList } from "./menu-list";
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
const refundText = (paise: number) =>
  `Your payment of ${formatRupees(paise)} reached us too late to make the order. Please collect it back in cash at the counter and show this message.`;

const scrollHere = (el: HTMLElement | null) => el?.scrollIntoView({ block: "center" });

/**
 * The guest's menu, cart and checkout. The cart and their name stay on the phone. `test`: the staff's pass for a test order.
 * Top to bottom: header (screen; later the show line, 8, and a Tamil/English switch, 9), notices, menu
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
    void findQrPayment({ idempotencyKey })
      .then((r) => {
        // Not paid (yet): asked again the next time the page opens.
        if (!r.ok || !r.data || localStorage.getItem(payingKey(token)) !== saved) return;
        localStorage.removeItem(payingKey(token));
        if (r.data.kind === "refund") return setRefund(r.data.amountPaise);
        localStorage.removeItem(cartKey(token));
        router.push(r.data.path);
      })
      .catch(() => undefined);
  }, [token, router]);
  const { count, subtotalPaise } = totals(cart, prices);
  const soldOut = cart.filter((l) => lines.get(lineKey(l))?.available === false);

  return (
    <div className="space-y-5">
      <header className="space-y-1 pt-1">
        <p className="text-xs font-medium tracking-[0.2em] text-primary/80 uppercase">KG Cinemas</p>
        <h1 className="font-display text-[26px] leading-tight font-bold">{screen.name}</h1>
        <p className="text-[15px] text-muted-foreground">
          {deliveries.every((d) => d === "collect") ? "Order here and collect at the counter." : "Order snacks and we'll bring them to you."}
        </p>
      </header>
      {test && <p className="rounded-xl border border-amber-400/30 bg-amber-400/10 p-3 text-sm font-medium text-amber-200">Test mode: this is a test order.</p>}
      {refund !== null && (
        // The page may reopen scrolled down the menu, where the guest was.
        <p
          ref={scrollHere}
          role="alert"
          className="rounded-xl border border-amber-400/30 bg-amber-400/10 p-3 text-sm font-medium text-amber-200"
          data-testid="guest-late-refund"
        >
          {refundText(refund)}
        </p>
      )}

      <MenuList menu={menu} cart={cart} onChange={update} />

      {count > 0 && (
        <div className="fixed inset-x-0 bottom-0 z-40 border-t border-border/60 bg-background/90 px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur">
          <div className="mx-auto max-w-lg">
            {/* The one filled amber button on the page: easy to find without lighting up the screen. */}
            <Button
              size="lg"
              className="font-display h-13 w-full justify-between rounded-2xl px-4 text-[17px] font-semibold"
              onClick={() => setCheckout(true)}
              data-testid="guest-checkout"
            >
              <span className="flex items-center gap-2">
                <ShoppingBag className="size-5" /> {count} {count === 1 ? "item" : "items"} ·{" "}
                <span className="tabular-nums">{formatRupees(subtotalPaise)}</span>
              </span>
              <span className="flex items-center gap-0.5">
                Continue <ChevronRight className="size-5" />
              </span>
            </Button>
          </div>
        </div>
      )}

      <Dialog open={checkout} onOpenChange={setCheckout}>
        <DialogContent className="max-h-[92dvh] overflow-y-auto rounded-2xl ring-border sm:max-w-md">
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
              onPlaced={() => localStorage.removeItem(cartKey(token))}
              onClose={() => setCheckout(false)}
            />
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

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
  screen: { rows: SeatRow[]; blocked: string[] };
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
  const [showId, setShowId] = useState(shows?.[0]?.id ?? null);
  const show = shows?.find((s) => s.id === showId) ?? shows?.[0] ?? null;
  const deliveries = show?.deliveries ?? allDeliveries;
  const [delivery, setDelivery] = useState<Delivery>(deliveries[0]!);
  const [seat, setSeat] = useState("");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  // One key per checkout: a second tap or a retry returns the same order. A changed order is a new checkout.
  const checkout = useRef({ of: "", key: "" });

  useEffect(() => {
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
  const ready = !pending && !soldOut && cart.length > 0 && name.trim() !== "" && (!needsSeat || seat !== "");

  return (
    <form
      className="grid gap-4"
      onSubmit={async (e) => {
        e.preventDefault();
        setError(null);
        setPending(true);
        localStorage.setItem(guestKey, JSON.stringify({ name: name.trim(), phone: phone.trim() }));
        const order = { token, showId: show?.id ?? null, delivery: chosen, seat, guestName: name, guestPhone: phone, notes, lines: cart };
        const of = JSON.stringify(order);
        if (checkout.current.of !== of) checkout.current = { of, key: newKey() };
        const idempotencyKey = checkout.current.key;
        const input = { ...order, idempotencyKey, device: deviceId(), test };
        const fail = (message: string) => {
          setPending(false);
          setError(message);
        };
        const offline = "Couldn't reach us. Check your connection and try again.";
        /** The payment went through: to the order, or how to get the money back. */
        const settled = (done: Paid) => {
          localStorage.removeItem(payingKey(token));
          if (done.kind === "refund") {
            checkout.current = { of: "", key: "" };
            return fail(refundText(done.amountPaise));
          }
          onPlaced();
          router.push(done.path);
        };
        const start = await startQrOnlineCheckout(input).catch(() => null);
        if (!start?.ok || !start.data) return fail(start && !start.ok ? start.error : offline);
        if (start.data.kind !== "pay") return settled(start.data);
        // Kept until the order is there, so it is found even if this page closes while paying.
        localStorage.setItem(payingKey(token), `${idempotencyKey}|${Date.now()}`);
        /** Money may have left the guest's account without this page hearing of it. */
        const late = async (message: string) => {
          const found = await findQrPayment({ idempotencyKey }).catch(() => null);
          return found?.ok && found.data ? settled(found.data) : fail(message);
        };
        let paid: Awaited<ReturnType<typeof payWithRazorpay>>;
        try {
          paid = await payWithRazorpay({
            keyId: start.data.keyId,
            razorpayOrderId: start.data.razorpayOrderId,
            amountPaise: start.data.amountPaise,
            payee: "KG Cinemas",
            name: name.trim(),
          });
        } catch (err) {
          return fail(err instanceof Error ? err.message : offline);
        }
        if (!paid) return late("Payment cancelled. Your order isn't placed yet.");
        const done = await confirmQrOnlinePayment(paid).catch(() => null);
        if (done?.ok && done.data) return settled(done.data);
        await late(done && !done.ok ? done.error : "We couldn't confirm the payment yet. If money left your account, show this screen at the counter.");
      }}
    >
      <DialogHeader>
        <DialogTitle className="font-display text-xl font-semibold">Your order · {formatRupees(total)}</DialogTitle>
        <DialogDescription>Pay now with UPI or card. Your order is placed once it is paid.</DialogDescription>
      </DialogHeader>
      {soldOut && <p className="rounded-lg bg-destructive/10 p-2 text-sm text-destructive">Something in your order just sold out. Remove it to continue.</p>}
      <ul className="divide-y divide-border/70 rounded-xl border border-border/70 bg-card" data-testid="guest-cart">
        {cart.map((l) => {
          const key = lineKey(l);
          const line = lines.get(key);
          return (
            <li key={key} className="flex items-center gap-2 px-3 py-2 text-[15px]">
              <span className="min-w-0 flex-1">
                {line?.name}
                {line?.available === false && <span className="block text-xs font-medium text-destructive">Sold out</span>}
              </span>
              <Button
                type="button"
                variant="outline"
                size="icon"
                aria-label={`One less ${line?.name}`}
                onClick={() => onCart(setQuantity(cart, key, line?.available === false ? 0 : l.quantity - 1))}
              >
                <Minus />
              </Button>
              <span className="w-5 text-center font-semibold tabular-nums">{l.quantity}</span>
              <Button
                type="button"
                variant="outline"
                size="icon"
                disabled={line?.available === false}
                aria-label={`One more ${line?.name}`}
                onClick={() => onCart(setQuantity(cart, key, l.quantity + 1))}
              >
                <Plus />
              </Button>
              <span className="w-20 text-right tabular-nums">{formatRupees((line?.pricePaise ?? 0) * l.quantity)}</span>
            </li>
          );
        })}
      </ul>
      {show && shows && shows.length > 1 && (
        <Field label="Your show">
          <NativeSelect value={show.id} onChange={(e) => setShowId(e.target.value)}>
            {shows.map((s) => (
              <option key={s.id} value={s.id}>
                {zonedClock(new Date(s.startsAt))} · {s.title}
              </option>
            ))}
          </NativeSelect>
        </Field>
      )}
      {show && shows?.length === 1 && (
        <p className="text-sm">
          For <span className="font-medium">{show.title}</span> at {zonedClock(new Date(show.startsAt))}
        </p>
      )}
      {deliveries.length > 1 && (
        <div role="radiogroup" aria-label="How you get your order" className="grid gap-2">
          {deliveries.map((d) => (
            <button
              key={d}
              type="button"
              role="radio"
              aria-checked={chosen === d}
              onClick={() => setDelivery(d)}
              className={cn(
                "min-h-12 rounded-xl border p-3 text-left text-sm",
                chosen === d ? "border-primary/60 bg-primary/10" : "border-border bg-card hover:bg-muted",
              )}
              data-testid={`guest-delivery-${d}`}
            >
              <span className="font-medium">{DELIVERY_LABEL[d]}</span>
              {d === "interval" && show?.intervalAt && (
                <span className="block text-xs text-muted-foreground">Interval at {zonedClock(new Date(show.intervalAt))}</span>
              )}
            </button>
          ))}
        </div>
      )}
      {needsSeat && <SeatPicker rows={screen.rows} blocked={screen.blocked} value={seat} onChange={setSeat} />}
      <Field label="Your name">
        <Input
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={60}
          autoComplete="given-name"
          className="h-12 rounded-xl text-base"
          data-testid="guest-name"
        />
      </Field>
      <Field label="Mobile (optional)" hint="Only if we need to reach you about this order">
        <Input
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
          maxLength={20}
          inputMode="tel"
          autoComplete="tel"
          className="h-12 rounded-xl text-base"
          data-testid="guest-phone"
        />
      </Field>
      <Field label="Anything we should know? (optional)">
        <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={200} rows={2} className="rounded-xl text-base" />
      </Field>
      {error && (
        <p role="alert" className="rounded-lg bg-destructive/10 p-2 text-sm text-destructive" data-testid="guest-error">
          {error}
        </p>
      )}
      <DialogFooter className="rounded-b-2xl">
        <Button type="button" variant="outline" size="lg" className="h-12 rounded-xl" onClick={onClose}>
          Back
        </Button>
        <Button type="submit" size="lg" className="font-display h-12 rounded-xl text-[17px] font-semibold" disabled={!ready} data-testid="guest-pay-online">
          {pending && <Loader2 className="animate-spin" />} Pay {formatRupees(total)}
        </Button>
      </DialogFooter>
    </form>
  );
}
