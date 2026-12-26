import type { Metadata } from "next";
import { Suspense } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { getQrSetting } from "@/lib/data/qr-setting";
import { guestMenu, guestPaymentChoices, orderableShows, screenByToken } from "@/lib/qr/orders";
import { GuestOrder } from "./guest-order";

export const metadata: Metadata = { title: "Order to your seat" };

export default function GuestPage({ params }: PageProps<"/q/[token]">) {
  return (
    <Suspense fallback={<Skeleton className="h-96 rounded-2xl" />}>
      <Guest params={params} />
    </Suspense>
  );
}

function Closed({ title, text }: { title: string; text: string }) {
  return (
    <div className="mt-10 space-y-2 text-center" data-testid="qr-closed">
      <p className="text-sm tracking-widest text-muted-foreground uppercase">KG Cinemas</p>
      <h1 className="text-xl font-semibold">{title}</h1>
      <p className="text-muted-foreground">{text}</p>
    </div>
  );
}

async function Guest({ params }: Pick<PageProps<"/q/[token]">, "params">) {
  const { token } = await params;
  const [setting, screen] = await Promise.all([getQrSetting(), screenByToken(token)]);
  if (!screen) return <Closed title="This QR code isn't in use" text="Please order at the counter." />;
  if (!setting.guestsCanOrder) return <Closed title={screen.name} text="Ordering from your seat isn't open right now. Please visit the counter." />;
  const [shows, menu, pay] = await Promise.all([orderableShows(screen.id, setting.windows, setting.deliveries), guestMenu(), guestPaymentChoices(setting)]);
  if (!pay.counter && !pay.online) return <Closed title={screen.name} text="Ordering from your seat isn't open right now. Please visit the counter." />;
  if (shows.length === 0) return <Closed title={screen.name} text="No show on this screen is taking orders right now. Orders open shortly before each show." />;
  if (menu.length === 0) return <Closed title={screen.name} text="The menu isn't ready yet. Please visit the counter." />;
  return (
    <GuestOrder
      token={token}
      screen={{ name: screen.name, rows: screen.seatRows }}
      shows={shows.map((s) => ({ ...s, startsAt: s.startsAt.toISOString(), intervalAt: s.intervalAt?.toISOString() ?? null, endsAt: s.endsAt.toISOString() }))}
      menu={menu}
      pay={{ counter: pay.counter, online: pay.online !== null }}
    />
  );
}
