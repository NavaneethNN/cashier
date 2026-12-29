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
    <Suspense fallback={<Skeleton className="h-96 rounded-2xl" />}>
      <Guest params={params} searchParams={searchParams} />
    </Suspense>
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
