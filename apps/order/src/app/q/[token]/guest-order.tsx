"use client";

import { useLayoutEffect, useState } from "react";
import { refundText } from "@/lib/cart-lines";
import { OrdersButton } from "@/components/order-links";
import { cartKey, draftKey, liveGoal } from "@/lib/guest-storage";
import { answer, FLIGHT_MS } from "@/lib/motion";
import { Dialog, DialogContent } from "@kg/ui/dialog";
import { formatRupeesShort } from "@kg/core/cash";
import { totals } from "@kg/qr/cart";
import type { GuestMenu } from "@kg/qr/orders";
import type { GuestUpsell } from "@kg/qr/upsell";
import { lineKey } from "@kg/qr/pricing";
import type { Delivery } from "@kg/qr/seats";
import { zonedClock } from "@kg/qr/show-times";
import { Checkout, PAGE } from "./checkout/checkout";
import { MenuHome } from "./menu-home";
import { OrderBar } from "./order-bar";
import { GoalLine } from "./spend-goal";
import type { ScreenView, Show } from "./types";
import { useBackClose } from "./use-back-close";
import { useGuestCart } from "./use-guest-cart";
import { usePaidReturn } from "./use-paid-return";
import { useSpendGoal } from "./use-spend-goal";
import { useUpsellOffer } from "./use-upsell-offer";

const NOTE = "rounded-2xl bg-amber-300/10 p-4 text-sm leading-6 font-medium text-amber-200";

const scrollHere = (el: HTMLElement | null) => el?.scrollIntoView({ block: "center" });

/**
 * The guest's menu, cart and checkout. The cart and their name stay on the phone. `test`: the staff's pass for a test order.
 * Top to bottom: notices, header (screen; later the show line, 8, and a Tamil/English switch, 9), menu
 * (MenuHome, whose comment lists what goes above and inside it), and the cart bar at the bottom.
 * The parts: the cart (use-guest-cart.ts), the premium suggestion (use-upsell-offer.ts), a payment made
 * before the page closed (use-paid-return.ts) and the checkout (checkout/).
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
  screen: ScreenView;
  shows: Show[] | null;
  deliveries: Delivery[];
  menu: GuestMenu;
  /** Admin → Upsell's rules on items on the menu now. */
  upsells?: GuestUpsell[];
  /** Admin → Upsell → Spend target is on. */
  spendTarget?: boolean;
  test: string | null;
}) {
  const { cart, update, items, lines, prices } = useGuestCart(token, menu);
  const { goal, keepGoal } = useSpendGoal(token, spendTarget);
  const [checkout, setCheckout] = useState(false);
  const [landMs, setLandMs] = useState(0);
  const [refund, setRefund] = useState<number | null>(null);
  usePaidReturn(token, test, setRefund);
  const { offer, changed, onOffer } = useUpsellOffer({ token, cart, lines, upsells, update });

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
  // Next keeps this page, hidden, after the guest is taken to their order: coming back, the paid checkout isn't open any more.
  useLayoutEffect(() => () => setCheckout(false), []);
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
        orders={<OrdersButton token={token} test={test} />}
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
