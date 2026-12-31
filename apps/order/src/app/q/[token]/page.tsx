import type { Metadata } from "next";
import { Suspense } from "react";
import { cn } from "cn";
import { getQrSetting } from "@kg/qr/qr-setting";
import { deliveriesNow } from "@kg/qr/seats";
import { canPayOnline, guestMenu, orderableShows, screenByToken } from "@kg/qr/orders";
import { CLOSED_TEXT, guestAccess } from "@kg/qr/test-pass";
import { guestUpsells } from "@kg/qr/upsell-store";
import { Notice } from "@/components/notice";
import { OrdersWhenClosed } from "@/components/order-links";
import { GuestOrder } from "./guest-order";

export const metadata: Metadata = { title: "Order to your seat" };

export default function GuestPage({ params, searchParams }: PageProps<"/q/[token]">) {
  return (
    <Suspense fallback={<Loading />}>
      <Guest params={params} searchParams={searchParams} />
    </Suspense>
  );
}

/** The shape of the menu's start (header, search, banner, circles, rows), so nothing jumps when it arrives. */
function Loading() {
  const bar = "shimmer rounded-full";
  return (
    <div role="status" aria-label="Loading the menu" className="px-4 pt-4">
      <div className="flex items-center gap-3">
        <div className="shimmer size-11 rounded-full" />
        <div className="flex-1 space-y-2">
          <div className={cn(bar, "h-4 w-32")} />
          <div className={cn(bar, "h-3 w-48")} />
        </div>
      </div>
      <div className="shimmer mt-5 h-12 rounded-2xl" />
      <div className="shimmer mt-4 h-44 rounded-3xl" />
      <div className={cn(bar, "mt-7 h-5 w-44")} />
      <div className="mt-4 flex gap-4 overflow-hidden">
        {Array.from({ length: 5 }, (_, n) => (
          <div key={n} className="flex shrink-0 flex-col items-center gap-2">
            <div className="shimmer size-[4.5rem] rounded-full" />
            <div className={cn(bar, "h-3 w-14")} />
          </div>
        ))}
      </div>
      {Array.from({ length: 3 }, (_, n) => (
        <div key={n} className="mt-8 flex gap-4">
          <div className="flex-1 space-y-2.5 pt-1">
            <div className={cn(bar, "h-4 w-40")} />
            <div className={cn(bar, "h-4 w-16")} />
            <div className={cn(bar, "h-3 w-full")} />
          </div>
          <div className="shimmer h-36 w-[9.25rem] rounded-2xl" />
        </div>
      ))}
    </div>
  );
}

async function Guest({ params, searchParams }: Pick<PageProps<"/q/[token]">, "params" | "searchParams">) {
  const [{ token }, { test }] = await Promise.all([params, searchParams]);
  const pass = typeof test === "string" ? test : null;
  const [setting, screen, access] = await Promise.all([getQrSetting(), screenByToken(token), guestAccess(pass)]);
  const closed = (title: string, text: string) => (
    <Notice title={title} text={text}>
      {/* Orders made before it closed are still on their way. */}
      <OrdersWhenClosed token={token} test={pass} />
    </Notice>
  );
  if (!screen) return <Notice title="This QR code isn't in use" text="Please order at the counter." />;
  if ("closed" in access) return closed(screen.name, CLOSED_TEXT[access.closed]);
  if (!setting.guestsCanOrder) return closed(screen.name, "Ordering from your seat isn't open right now. Please visit the counter.");
  if (setting.paused)
    return closed(screen.name, setting.pauseNote ?? "We've stopped taking orders for a little while. Please try again soon, or visit the counter.");
  const [shows, menu, pay, upsells] = await Promise.all([
    setting.useShows ? orderableShows(screen.id, setting.windows, setting.deliveries) : null,
    guestMenu(access.tables),
    canPayOnline(setting),
    // Suggestions are extra: the menu still opens without them.
    guestUpsells().catch((error: unknown) => {
      console.error("Upsell rules could not be read", error);
      return [];
    }),
  ]);
  if (!pay) return closed(screen.name, "Ordering from your seat isn't open right now. Please visit the counter.");
  if (shows?.length === 0) return closed(screen.name, "No show on this screen is taking orders right now. Orders open shortly before each show.");
  if (menu.length === 0) return closed(screen.name, "The menu isn't ready yet. Please visit the counter.");
  return (
    <GuestOrder
      token={token}
      screen={{ name: screen.name, rows: screen.seatRows, blocked: screen.blockedSeats }}
      deliveries={deliveriesNow(setting.deliveries, setting.useShows)}
      shows={
        shows?.map((s) => ({ ...s, startsAt: s.startsAt.toISOString(), intervalAt: s.intervalAt?.toISOString() ?? null, endsAt: s.endsAt.toISOString() })) ??
        null
      }
      menu={menu}
      upsells={upsells}
      spendTarget={setting.spendTarget}
      test={access.test ? pass : null}
    />
  );
}
