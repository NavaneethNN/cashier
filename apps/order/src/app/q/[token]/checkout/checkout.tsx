"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import type { Line } from "@/lib/cart-lines";
import { askQrSpendTarget } from "@/actions/order";
import { type Draft, deviceId, draftKey, guestKey, type KeptGoal, liveGoal, readDraft } from "@/lib/guest-storage";
import { preloadRazorpay } from "@/lib/razorpay-checkout";
import { DialogDescription, DialogTitle } from "@kg/ui/dialog";
import type { CartLine } from "@kg/qr/cart";
import { type Delivery, normalizeSeat } from "@kg/qr/seats";
import { zonedClock } from "@kg/qr/show-times";
import { discountFor } from "@kg/qr/spend-target";
import { SpendGoal } from "../spend-goal";
import type { ScreenView, Show } from "../types";
import { useBackClose } from "../use-back-close";
import { Bill } from "./bill";
import { CartSection } from "./cart-section";
import { GuestDetails } from "./guest-details";
import { whatsMissing } from "./missing";
import { PayBar } from "./pay-bar";
import { type CheckoutKey, payOnline } from "./pay-online";
import { PlaceSection } from "./place-section";
import { PlaceSheet } from "./place-sheet";

/** The cart and checkout: a page of its own over the menu on a phone, a window on anything wider. */
export const PAGE = "guest-page flex max-h-[92dvh] flex-col gap-0 overflow-hidden rounded-3xl bg-background p-0 text-base ring-white/10 sm:max-w-lg";

/**
 * The cart, laid out like the delivery apps' checkout: what is in it (with − and +), where it goes, who it is
 * for, the bill, and Pay at the bottom. The seat is picked in a sheet over it, which opens by itself when
 * nothing is chosen yet. Only the middle scrolls; the title and Pay stay. Paying itself: ./pay-online.ts.
 */
export function Checkout({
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
  screen: ScreenView;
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
  const checkout: CheckoutKey = useRef({ of: "", key: "", at: 0 });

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
  const todo = whatsMissing({ soldOut, needsSeat, seat, name });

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
        await payOnline({
          order: {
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
          },
          test,
          checkout,
          name,
          phone,
          description: needsSeat ? `Food order · Seat ${seat}` : "Food order · Collect at the counter",
          setStep,
          setError,
          onPlaced: () => onPlaced(discount > 0),
          router,
        });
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
        <CartSection cart={cart} lines={lines} onCart={onCart} onClose={onClose} notes={notes} onNotes={setNotes} />
        {live && <SpendGoal target={live} totalPaise={total} onMore={onClose} />}
        <PlaceSection
          screenName={screen.name}
          toSeat={toSeat}
          canCollect={canCollect}
          needsSeat={needsSeat}
          seat={seat}
          when={when}
          film={film}
          choices={choices}
          onDelivery={setDelivery}
          onPlace={() => go("place")}
        />
        <GuestDetails name={name} onName={setName} phone={phone} onPhone={setPhone} />
        <Bill total={total} discount={discount} />
      </div>

      <PayBar
        error={error}
        soldOut={soldOut}
        total={toPay}
        todo={todo}
        step={step}
        needsSeat={needsSeat}
        seat={seat}
        empty={cart.length === 0}
        onPlace={() => go("place")}
      />

      <PlaceSheet
        open={placing}
        onClose={() => go("review")}
        screen={screen}
        shows={shows}
        show={show}
        onShow={setShowId}
        toSeat={toSeat}
        needsSeat={needsSeat}
        chosen={chosen}
        interval={interval}
        seat={seat}
        onSeat={setSeat}
        onDelivery={setDelivery}
        canCollect={canCollect}
      />
    </form>
  );
}
