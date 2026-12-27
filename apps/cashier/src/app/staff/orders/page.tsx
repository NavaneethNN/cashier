import type { Metadata } from "next";
import { Suspense } from "react";
import { QrOrderCard } from "@/components/qr/order-card";
import { OrderSound } from "@/components/qr/order-sound";
import { PauseOrdering } from "@/components/qr/pause-ordering";
import { QrLive } from "@/components/qr/qr-live";
import { SectionTabs } from "@/components/qr/section-tabs";
import { QrStaffFrame } from "@/components/qr/staff-frame";
import { CardGridSkeleton } from "@/components/skeletons";
import { qrCaps, requireQrStaff } from "@/lib/auth/qr";
import { getQrSetting } from "@kg/qr/qr-setting";
import { getOpenOrders, qrBoardVersion, sectionNames } from "@kg/qr/orders";
import { counterCards } from "@kg/qr/routing";
import { sectionChoice } from "@/lib/qr/section-choice";

export const metadata: Metadata = { title: "QR orders" };

export default function StaffOrdersPage() {
  return (
    <Suspense fallback={<CardGridSkeleton />}>
      <StaffOrders />
    </Suspense>
  );
}

/**
 * The counter and runners of a section: what it hands over (whole orders for the seats it serves,
 * or its own parts when sections deliver separately), ready first, then what is still being made.
 */
async function StaffOrders() {
  const session = await requireQrStaff();
  const caps = qrCaps(session);
  const back = session.access.onRoster ? "/staff" : "/admin";
  const setting = await getQrSetting();
  if (!setting.enabled) {
    return (
      <QrStaffFrame title="QR orders" back={back}>
        <p className="text-sm text-muted-foreground">QR ordering is off.</p>
      </QrStaffFrame>
    );
  }
  // The stamp is read first, so a change made while the page loads makes the next check reload it.
  const version = await qrBoardVersion();
  const [open, names, { sections, section }] = await Promise.all([getOpenOrders(), sectionNames(), sectionChoice(session)]);
  const cards = counterCards(open, section);
  const ready = cards.filter((c) => c.status === "ready");
  const making = cards.filter((c) => c.status !== "ready");
  return (
    <QrStaffFrame title="QR orders" back={back}>
      <QrLive version={version} background />
      <SectionTabs sections={sections} section={section} />
      <div className="flex flex-wrap gap-2 [&>[role=status]]:w-full">
        <OrderSound keys={ready.map((c) => `${c.order.id}:${c.partNo ?? 0}`)} what="READY" />
        <PauseOrdering paused={setting.paused} note={setting.pauseNote} canPause={caps.prepares || caps.handsOver || caps.manages} />
      </div>
      <section className="space-y-2">
        <h2 className="font-semibold">Ready to hand over ({ready.length})</h2>
        {ready.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nothing ready yet.</p>
        ) : (
          <ul className="grid gap-3 md:grid-cols-2">
            {ready.map((c) => (
              <QrOrderCard key={`${c.order.id}:${c.partNo}`} order={c.order} partNo={c.partNo} caps={caps} sections={names} />
            ))}
          </ul>
        )}
      </section>
      <section className="space-y-2">
        <h2 className="font-semibold">Being made ({making.length})</h2>
        {making.length === 0 ? (
          <p className="text-sm text-muted-foreground">No other open orders.</p>
        ) : (
          <ul className="grid gap-3 md:grid-cols-2">
            {making.map((c) => (
              <QrOrderCard key={`${c.order.id}:${c.partNo}`} order={c.order} partNo={c.partNo} caps={{ ...caps, prepares: false }} sections={names} />
            ))}
          </ul>
        )}
      </section>
    </QrStaffFrame>
  );
}
