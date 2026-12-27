import type { Metadata } from "next";
import { Suspense } from "react";
import { Skeleton } from "@kg/ui/skeleton";
import { getQrSetting } from "@kg/qr/qr-setting";
import { deliveriesNow } from "@kg/qr/seats";
import { guestMenu, guestPaymentChoices, orderableShows, screenByToken } from "@kg/qr/orders";
import { Notice } from "@/components/notice";
import { GuestOrder } from "./guest-order";

export const metadata: Metadata = { title: "Order to your seat" };

export default function GuestPage({ params }: PageProps<"/q/[token]">) {
  return (
    <Suspense fallback={<Skeleton className="h-96 rounded-2xl" />}>
      <Guest params={params} />
    </Suspense>
  );
}

async function Guest({ params }: Pick<PageProps<"/q/[token]">, "params">) {
  const { token } = await params;
  const [setting, screen] = await Promise.all([getQrSetting(), screenByToken(token)]);
  if (!screen) return <Notice title="This QR code isn't in use" text="Please order at the counter." />;
  if (!setting.guestsCanOrder) return <Notice title={screen.name} text="Ordering from your seat isn't open right now. Please visit the counter." />;
  if (setting.paused) return <Notice title={screen.name} text={setting.pauseNote ?? "We've stopped taking orders for a little while. Please try again soon, or visit the counter."} />;
  const [shows, menu, pay] = await Promise.all([setting.useShows ? orderableShows(screen.id, setting.windows, setting.deliveries) : null, guestMenu(), guestPaymentChoices(setting)]);
  if (!pay.counter && !pay.online) return <Notice title={screen.name} text="Ordering from your seat isn't open right now. Please visit the counter." />;
  if (shows?.length === 0) return <Notice title={screen.name} text="No show on this screen is taking orders right now. Orders open shortly before each show." />;
  if (menu.length === 0) return <Notice title={screen.name} text="The menu isn't ready yet. Please visit the counter." />;
  return (
    <GuestOrder
      token={token}
      screen={{ name: screen.name, rows: screen.seatRows, blocked: screen.blockedSeats }}
      deliveries={deliveriesNow(setting.deliveries, setting.useShows)}
      shows={shows?.map((s) => ({ ...s, startsAt: s.startsAt.toISOString(), intervalAt: s.intervalAt?.toISOString() ?? null, endsAt: s.endsAt.toISOString() })) ?? null}
      menu={menu}
      pay={{ counter: pay.counter, online: pay.online !== null }}
    />
  );
}
