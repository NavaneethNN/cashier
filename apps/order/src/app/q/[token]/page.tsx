import type { Metadata } from "next";
import { Suspense } from "react";
import { Skeleton } from "@kg/ui/skeleton";
import { getQrSetting } from "@kg/qr/qr-setting";
import { deliveriesNow } from "@kg/qr/seats";
import { canPayOnline, guestMenu, orderableShows, screenByToken } from "@kg/qr/orders";
import { CLOSED_TEXT, guestAccess } from "@kg/qr/test-pass";
import { Notice } from "@/components/notice";
import { GuestOrder } from "./guest-order";

export const metadata: Metadata = { title: "Order to your seat" };

export default function GuestPage({ params, searchParams }: PageProps<"/q/[token]">) {
  return (
    <Suspense fallback={<Loading />}>
      <Guest params={params} searchParams={searchParams} />
    </Suspense>
  );
}

/** The shape of the menu's start, so nothing jumps when it arrives. */
function Loading() {
  return (
    <div role="status" aria-label="Loading the menu">
      <div className="flex flex-col items-center gap-4 pt-1 pb-5 md:pt-12 md:pb-10">
        <Skeleton className="h-8 w-44 rounded-full" />
        <Skeleton className="h-10 w-72 rounded-full" />
        <Skeleton className="h-5 w-48 rounded-full" />
      </div>
      <Skeleton className="mx-auto h-12 max-w-xl rounded-full" />
      <div className="guest-tiles mt-4 grid grid-cols-3 gap-2 min-[560px]:grid-cols-4 md:mt-8 md:gap-4">
        {Array.from({ length: 12 }, (_, n) => (
          <Skeleton key={n} className="h-24 rounded-3xl md:h-36" />
        ))}
      </div>
    </div>
  );
}

async function Guest({ params, searchParams }: Pick<PageProps<"/q/[token]">, "params" | "searchParams">) {
  const [{ token }, { test }] = await Promise.all([params, searchParams]);
  const pass = typeof test === "string" ? test : null;
  const [setting, screen, access] = await Promise.all([getQrSetting(), screenByToken(token), guestAccess(pass)]);
  if (!screen) return <Notice title="This QR code isn't in use" text="Please order at the counter." />;
  if ("closed" in access) return <Notice title={screen.name} text={CLOSED_TEXT[access.closed]} />;
  if (!setting.guestsCanOrder) return <Notice title={screen.name} text="Ordering from your seat isn't open right now. Please visit the counter." />;
  if (setting.paused)
    return (
      <Notice title={screen.name} text={setting.pauseNote ?? "We've stopped taking orders for a little while. Please try again soon, or visit the counter."} />
    );
  const [shows, menu, pay] = await Promise.all([
    setting.useShows ? orderableShows(screen.id, setting.windows, setting.deliveries) : null,
    guestMenu(access.tables),
    canPayOnline(setting),
  ]);
  if (!pay) return <Notice title={screen.name} text="Ordering from your seat isn't open right now. Please visit the counter." />;
  if (shows?.length === 0)
    return <Notice title={screen.name} text="No show on this screen is taking orders right now. Orders open shortly before each show." />;
  if (menu.length === 0) return <Notice title={screen.name} text="The menu isn't ready yet. Please visit the counter." />;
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
      test={access.test ? pass : null}
    />
  );
}
