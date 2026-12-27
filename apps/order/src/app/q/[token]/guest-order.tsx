"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Minus, Plus, ShoppingBag } from "lucide-react";
import { cn } from "cn";
import { confirmQrOnlinePayment, findQrPayment, placeQrOrder, startQrOnlineCheckout } from "@/actions/order";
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
/** The online checkout that was open last, to find its order if the page closed while paying. */
const payingKey = (token: string) => `qr-paying:${token}`;

/** The guest's menu, cart and checkout. The cart and their name stay on the phone. */
export type GuestPay = { counter: boolean; online: boolean };

export function GuestOrder({ token, screen, shows, deliveries, menu, pay }: { token: string; screen: { name: string; rows: SeatRow[]; blocked: string[] }; shows: Show[] | null; deliveries: Delivery[]; menu: GuestMenu; pay: GuestPay }) {
  const [cart, setCart] = useState<CartLine[]>([]);
  const [checkout, setCheckout] = useState(false);
  const items = useMemo(() => menu.flatMap((c) => c.items), [menu]);
  // Each thing that can be in the cart: an item, or an item in a size.
  const lines = useMemo(
    () =>
      new Map(
        items.flatMap((i) =>
          i.sizes.length
            ? i.sizes.map((z) => [lineKey({ itemId: i.id, sizeId: z.id }), { name: itemLabel(i.name, z.name), pricePaise: z.pricePaise, available: i.isAvailable }] as const)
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
    if (!(Date.now() - Number(at) < 2 * 3600_000)) return localStorage.removeItem(payingKey(token));
    void findQrPayment({ idempotencyKey })
      .then((r) => {
        // Not paid (yet): asked again the next time the page opens.
        if (!r.ok || !r.data || localStorage.getItem(payingKey(token)) !== saved) return;
        localStorage.removeItem(payingKey(token));
        localStorage.removeItem(cartKey(token));
        router.push(r.data.path);
      })
      .catch(() => undefined);
  }, [token, router]);
  const { count, subtotalPaise } = totals(cart, prices);
  const soldOut = cart.filter((l) => lines.get(lineKey(l))?.available === false);

  return (
    <div className="space-y-5">
      <header>
        <p className="text-xs tracking-widest text-muted-foreground uppercase">KG Cinemas</p>
        <h1 className="text-2xl font-bold">{screen.name}</h1>
        <p className="text-sm text-muted-foreground">{deliveries.every((d) => d === "collect") ? "Order here and collect at the counter." : "Order snacks and we'll bring them to you."}{pay.counter && !pay.online ? " Pay at the counter or when it reaches you." : ""}</p>
      </header>

      <MenuList menu={menu} cart={cart} onChange={update} />

      {count > 0 && (
        <div className="fixed inset-x-0 bottom-0 z-40 border-t bg-card/95 p-3 backdrop-blur">
          <div className="mx-auto max-w-lg">
            <Button size="lg" className="h-12 w-full text-base" onClick={() => setCheckout(true)} data-testid="guest-checkout">
              <ShoppingBag /> {count} {count === 1 ? "item" : "items"} · {formatRupees(subtotalPaise)} · Continue
            </Button>
          </div>
        </div>
      )}

      <Dialog open={checkout} onOpenChange={setCheckout}>
        <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-md">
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
              pay={pay}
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
  pay,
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
  pay: GuestPay;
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
        const online = (e.nativeEvent as SubmitEvent).submitter?.getAttribute("data-pay") === "online";
        setError(null);
        setPending(true);
        localStorage.setItem(guestKey, JSON.stringify({ name: name.trim(), phone: phone.trim() }));
        const order = { token, showId: show?.id ?? null, delivery: chosen, seat, guestName: name, guestPhone: phone, notes, lines: cart };
        const of = JSON.stringify(order);
        if (checkout.current.of !== of) checkout.current = { of, key: crypto.randomUUID() };
        const idempotencyKey = checkout.current.key;
        const input = { ...order, idempotencyKey };
        const fail = (message: string) => {
          setPending(false);
          setError(message);
        };
        const offline = "Couldn't reach us. Check your connection and try again.";
        if (!online) {
          const result = await placeQrOrder(input).catch(() => null);
          if (result?.ok && result.data) {
            onPlaced();
            router.push(result.data.path);
            return;
          }
          return fail(result && !result.ok ? result.error : offline);
        }
        const start = await startQrOnlineCheckout(input).catch(() => null);
        if (!start?.ok || !start.data) return fail(start && !start.ok ? start.error : offline);
        if (start.data.kind === "order") {
          onPlaced();
          router.push(start.data.path);
          return;
        }
        // Kept until the order is there, so it is found even if this page closes while paying.
        localStorage.setItem(payingKey(token), `${idempotencyKey}|${Date.now()}`);
        /** Money may have left the guest's account without this page hearing of it. */
        const late = async (message: string) => {
          const found = await findQrPayment({ idempotencyKey }).catch(() => null);
          if (!found?.ok || !found.data) return fail(message);
          localStorage.removeItem(payingKey(token));
          onPlaced();
          router.push(found.data.path);
        };
        let paid: Awaited<ReturnType<typeof payWithRazorpay>>;
        try {
          paid = await payWithRazorpay({ keyId: start.data.keyId, razorpayOrderId: start.data.razorpayOrderId, amountPaise: start.data.amountPaise, payee: "KG Cinemas", name: name.trim() });
        } catch (err) {
          return fail(err instanceof Error ? err.message : offline);
        }
        if (!paid) return late("Payment cancelled. Your order isn't placed yet.");
        const done = await confirmQrOnlinePayment(paid).catch(() => null);
        if (done?.ok && done.data) {
          localStorage.removeItem(payingKey(token));
          onPlaced();
          router.push(done.data.path);
          return;
        }
        await late(done && !done.ok ? done.error : "We couldn't confirm the payment yet. If money left your account, show this screen at the counter.");
      }}
    >
      <DialogHeader>
        <DialogTitle>Your order · {formatRupees(total)}</DialogTitle>
        <DialogDescription>
          {pay.online && pay.counter
            ? "Pay now with UPI or card, or pay at the counter or to the staff member who brings it."
            : pay.online
              ? "Pay now with UPI or card."
              : "Pay at the counter, or to the staff member who brings it."}
        </DialogDescription>
      </DialogHeader>
      {soldOut && <p className="rounded-lg bg-destructive/10 p-2 text-sm text-destructive">Something in your order just sold out. Remove it to continue.</p>}
      <ul className="divide-y rounded-xl border" data-testid="guest-cart">
        {cart.map((l) => {
          const key = lineKey(l);
          const line = lines.get(key);
          return (
            <li key={key} className="flex items-center gap-2 px-3 py-2 text-sm">
              <span className="min-w-0 flex-1">
                {line?.name}
                {line?.available === false && <span className="block text-xs text-destructive">Sold out</span>}
              </span>
              <Button type="button" variant="outline" size="icon" aria-label={`One less ${line?.name}`} onClick={() => onCart(setQuantity(cart, key, line?.available === false ? 0 : l.quantity - 1))}>
                <Minus />
              </Button>
              <span className="w-5 text-center font-semibold tabular-nums">{l.quantity}</span>
              <Button type="button" variant="outline" size="icon" disabled={line?.available === false} aria-label={`One more ${line?.name}`} onClick={() => onCart(setQuantity(cart, key, l.quantity + 1))}>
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
              className={cn("rounded-xl border p-3 text-left text-sm", chosen === d ? "border-primary bg-primary/10" : "hover:bg-muted")}
              data-testid={`guest-delivery-${d}`}
            >
              <span className="font-medium">{DELIVERY_LABEL[d]}</span>
              {d === "interval" && show?.intervalAt && <span className="block text-xs text-muted-foreground">Interval at {zonedClock(new Date(show.intervalAt))}</span>}
            </button>
          ))}
        </div>
      )}
      {needsSeat && <SeatPicker rows={screen.rows} blocked={screen.blocked} value={seat} onChange={setSeat} />}
      <Field label="Your name">
        <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} autoComplete="given-name" className="h-11 text-base" data-testid="guest-name" />
      </Field>
      <Field label="Mobile (optional)" hint="Only if we need to reach you about this order">
        <Input value={phone} onChange={(e) => setPhone(e.target.value)} maxLength={14} inputMode="tel" autoComplete="tel" className="h-11 text-base" data-testid="guest-phone" />
      </Field>
      <Field label="Anything we should know? (optional)">
        <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={200} rows={2} />
      </Field>
      {error && (
        <p role="alert" className="rounded-lg bg-destructive/10 p-2 text-sm text-destructive" data-testid="guest-error">
          {error}
        </p>
      )}
      <DialogFooter>
        <Button type="button" variant="outline" size="lg" onClick={onClose}>
          Back
        </Button>
        {pay.counter && (
          <Button type="submit" size="lg" variant={pay.online ? "outline" : "default"} data-pay="counter" disabled={!ready} data-testid="guest-place">
            {pending && !pay.online && <Loader2 className="animate-spin" />} {pay.online ? "Pay later" : "Place order"}
          </Button>
        )}
        {pay.online && (
          <Button type="submit" size="lg" data-pay="online" disabled={!ready} data-testid="guest-pay-online">
            {pending && <Loader2 className="animate-spin" />} Pay {formatRupees(total)}
          </Button>
        )}
      </DialogFooter>
    </form>
  );
}
