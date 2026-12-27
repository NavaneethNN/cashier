import type { Metadata } from "next";
import { Suspense } from "react";
import { QrOrderCard } from "@/components/qr/order-card";
import { QrLive } from "@/components/qr/qr-live";
import { QrStaffFrame } from "@/components/qr/staff-frame";
import { CardGridSkeleton } from "@/components/skeletons";
import { qrCaps, requireQrStaff } from "@/lib/auth/qr";
import { getQrSetting } from "@/lib/data/qr-setting";
import { getOpenOrders, qrBoardVersion, sectionNames } from "@/lib/qr/orders";

export const metadata: Metadata = { title: "QR orders" };

export default function StaffOrdersPage() {
  return (
    <Suspense fallback={<CardGridSkeleton />}>
      <StaffOrders />
    </Suspense>
  );
}

/** The counter and runners: ready orders to hand over first, then the rest still being made. */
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
  const [open, sections] = await Promise.all([getOpenOrders(), sectionNames()]);
  const ready = open.filter((o) => o.status === "ready");
  const making = open.filter((o) => o.status !== "ready");
  return (
    <QrStaffFrame title="QR orders" back={back}>
      <QrLive version={version} />
      <section className="space-y-2">
        <h2 className="font-semibold">Ready to hand over ({ready.length})</h2>
        {ready.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nothing ready yet.</p>
        ) : (
          <ul className="grid gap-3 md:grid-cols-2">
            {ready.map((o) => (
              <QrOrderCard key={o.id} order={o} caps={caps} sections={sections} />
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
            {making.map((o) => (
              <QrOrderCard key={o.id} order={o} caps={{ ...caps, prepares: false }} sections={sections} />
            ))}
          </ul>
        )}
      </section>
    </QrStaffFrame>
  );
}
