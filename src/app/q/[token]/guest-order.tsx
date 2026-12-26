"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Minus, Plus, ShoppingBag } from "lucide-react";
import { cn } from "cn";
import { confirmQrOnlinePayment, placeQrOrder, startQrOnlineCheckout } from "@/actions/qr-orders";
import { payWithRazorpay } from "@/lib/qr/razorpay-checkout";
import { Field } from "@/components/field";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { formatRupees } from "@/lib/cash";
import { type CartLine, parseCart, quantityOf, reconcile, setQuantity, totals } from "@/lib/qr/cart";
import type { GuestMenu } from "@/lib/qr/orders";
import { DELIVERY_LABEL, type Delivery, normalizeSeat, type SeatRow } from "@/lib/qr/seats";
import { zonedClock } from "@/lib/qr/show-times";

type Show = { id: string; title: string; startsAt: string; intervalAt: string | null; endsAt: string; deliveries: Delivery[] };

const cartKey = (token: string) => `qr-cart:${token}`;
const guestKey = "qr-guest";

/** The guest's menu, cart and checkout. The cart and their name stay on the phone. */
export type GuestPay = { counter: boolean; online: boolean };

export function GuestOrder({ token, screen, shows, menu, pay }: { token: string; screen: { name: string; rows: SeatRow[] }; shows: Show[]; menu: GuestMenu; pay: GuestPay }) {
  const [cart, setCart] = useState<CartLine[]>([]);
  const [checkout, setCheckout] = useState(false);
  const items = useMemo(() => menu.flatMap((c) => c.items), [menu]);
  const prices = useMemo(() => new Map(items.map((i) => [i.id, i.pricePaise])), [items]);

  useEffect(() => {
    const saved = reconcile(parseCart(localStorage.getItem(cartKey(token))), new Set(items.map((i) => i.id)));
    // Loading the saved cart once the page is in the browser.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setCart(saved);
  }, [token, items]);
  const update = (next: CartLine[]) => {
    setCart(next);
    localStorage.setItem(cartKey(token), JSON.stringify(next));
  };
  const { count, subtotalPaise } = totals(cart, prices);
  const soldOut = cart.filter((l) => items.find((i) => i.id === l.itemId)?.isAvailable === false);

  return (
    <div className="space-y-5">
      <header>
        <p className="text-xs tracking-widest text-muted-foreground uppercase">KG Cinemas</p>
        <h1 className="text-2xl font-bold">{screen.name}</h1>
        <p className="text-sm text-muted-foreground">Order snacks and we&apos;ll bring them to you. Pay at the counter or when it reaches you.</p>
      </header>

      {menu.map((c) => (
        <section key={c.id} className="space-y-2">
          <h2 className="text-lg font-semibold">{c.name}</h2>
          <ul className="divide-y rounded-2xl border bg-card">
            {c.items.map((i) => {
              const q = quantityOf(cart, i.id);
              return (
                <li key={i.id} className={cn("flex items-center gap-3 p-3", !i.isAvailable && "opacity-50")} data-testid={`guest-item-${i.name}`}>
                  <span
                    className={cn("flex size-4 shrink-0 items-center justify-center rounded-sm border-2", i.isVeg ? "border-green-600" : "border-red-600")}
                    aria-label={i.isVeg ? "Veg" : "Non-veg"}
                  >
                    <span className={cn("size-1.5 rounded-full", i.isVeg ? "bg-green-600" : "bg-red-600")} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">{i.name}</p>
                    {i.description && <p className="text-xs text-muted-foreground">{i.description}</p>}
                    <p className="text-sm tabular-nums">{i.isAvailable ? formatRupees(i.pricePaise) : "Sold out"}</p>
                  </div>
                  {i.isAvailable &&
                    (q === 0 ? (
                      <Button variant="outline" size="lg" onClick={() => update(setQuantity(cart, i.id, 1))} data-testid={`guest-add-${i.name}`}>
                        Add
                      </Button>
                    ) : (
                      <div className="flex items-center gap-2">
                        <Button variant="outline" size="icon-lg" aria-label={`One less ${i.name}`} onClick={() => update(setQuantity(cart, i.id, q - 1))}>
                          <Minus />
                        </Button>
                        <span className="w-6 text-center font-semibold tabular-nums">{q}</span>
                        <Button variant="outline" size="icon-lg" aria-label={`One more ${i.name}`} onClick={() => update(setQuantity(cart, i.id, q + 1))}>
                          <Plus />
                        </Button>
                      </div>
                    ))}
                </li>
              );
            })}
          </ul>
        </section>
      ))}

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
              rows={screen.rows}
              shows={shows}
              cart={cart}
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
  rows,
  shows,
  cart,
  total,
  soldOut,
  pay,
  onPlaced,
  onClose,
}: {
  token: string;
  rows: SeatRow[];
  shows: Show[];
  cart: CartLine[];
  total: number;
  soldOut: boolean;
  pay: GuestPay;
  onPlaced: () => void;
  onClose: () => void;
}) {
  const router = useRouter();
  const [showId, setShowId] = useState(shows[0]!.id);
  const show = shows.find((s) => s.id === showId) ?? shows[0]!;
  const [delivery, setDelivery] = useState<Delivery>(show.deliveries[0]!);
  const [seat, setSeat] = useState("");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  // One key per checkout: a second tap or a retry returns the same order.
  const [idempotencyKey] = useState(() => crypto.randomUUID());

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(guestKey) ?? "{}") as { name?: string; phone?: string };
      // Filling in the name and number saved on this phone last time.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (typeof saved.name === "string") setName(saved.name);
      if (typeof saved.phone === "string") setPhone(saved.phone);
    } catch {}
  }, []);

  const deliveries = show.deliveries;
  const chosen = deliveries.includes(delivery) ? delivery : deliveries[0]!;
  const needsSeat = chosen !== "collect";
  const seatOk = !needsSeat || normalizeSeat(rows, seat) !== null;

  return (
    <form
      className="grid gap-4"
      onSubmit={async (e) => {
        e.preventDefault();
        const online = (e.nativeEvent as SubmitEvent).submitter?.getAttribute("data-pay") === "online";
        setError(null);
        setPending(true);
        localStorage.setItem(guestKey, JSON.stringify({ name: name.trim(), phone: phone.trim() }));
        const input = { token, showId: show.id, delivery: chosen, seat, guestName: name, guestPhone: phone, notes, lines: cart, idempotencyKey };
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
        let paid: Awaited<ReturnType<typeof payWithRazorpay>>;
        try {
          paid = await payWithRazorpay({ keyId: start.data.keyId, razorpayOrderId: start.data.razorpayOrderId, amountPaise: start.data.amountPaise, payee: "KG Cinemas", name: name.trim() });
        } catch (err) {
          return fail(err instanceof Error ? err.message : offline);
        }
        if (!paid) return fail("Payment cancelled. Your order isn't placed yet.");
        const done = await confirmQrOnlinePayment(paid).catch(() => null);
        if (done?.ok && done.data) {
          onPlaced();
          router.push(done.data.path);
          return;
        }
        fail(done && !done.ok ? done.error : "We couldn't confirm the payment yet. If money left your account, show this screen at the counter.");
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
      {soldOut && <p className="rounded-lg bg-destructive/10 p-2 text-sm text-destructive">Something in your order just sold out. Go back and remove it.</p>}
      {shows.length > 1 && (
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
      {shows.length === 1 && (
        <p className="text-sm">
          For <span className="font-medium">{show.title}</span> at {zonedClock(new Date(show.startsAt))}
        </p>
      )}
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
            {d === "interval" && show.intervalAt && <span className="block text-xs text-muted-foreground">Interval at {zonedClock(new Date(show.intervalAt))}</span>}
          </button>
        ))}
      </div>
      {needsSeat && (
        <Field label="Seat number" hint="As printed on your ticket, like F12" error={seat && !seatOk ? "That seat isn't on this screen" : undefined}>
          <Input value={seat} onChange={(e) => setSeat(e.target.value.toUpperCase())} maxLength={4} autoCapitalize="characters" inputMode="text" className="h-11 text-base" data-testid="guest-seat" />
        </Field>
      )}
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
          <Button type="submit" size="lg" variant={pay.online ? "outline" : "default"} data-pay="counter" disabled={pending || soldOut || !name.trim() || !seatOk || (needsSeat && !seat)} data-testid="guest-place">
            {pending && !pay.online && <Loader2 className="animate-spin" />} {pay.online ? "Pay later" : "Place order"}
          </Button>
        )}
        {pay.online && (
          <Button type="submit" size="lg" data-pay="online" disabled={pending || soldOut || !name.trim() || !seatOk || (needsSeat && !seat)} data-testid="guest-pay-online">
            {pending && <Loader2 className="animate-spin" />} Pay {formatRupees(total)}
          </Button>
        )}
      </DialogFooter>
    </form>
  );
}
