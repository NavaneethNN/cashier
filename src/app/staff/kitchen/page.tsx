import type { Metadata } from "next";
import { Suspense } from "react";
import { QrOrderCard } from "@/components/qr/order-card";
import { QrLive } from "@/components/qr/qr-live";
import { QrStaffFrame } from "@/components/qr/staff-frame";
import { CardGridSkeleton } from "@/components/skeletons";
import { qrCaps, requireQrStaff } from "@/lib/auth/qr";
import { getQrSetting } from "@/lib/data/qr-setting";
import { getOpenOrders, qrBoardVersion, sectionNames } from "@/lib/qr/orders";

export const metadata: Metadata = { title: "Kitchen display" };

export default function KitchenPage() {
  return (
    <Suspense fallback={<CardGridSkeleton />}>
      <Kitchen />
    </Suspense>
  );
}

/** New and in-progress QR orders, oldest first, for whoever prepares them. Refreshes by itself. */
async function Kitchen() {
  const session = await requireQrStaff();
  const caps = qrCaps(session);
  const back = session.access.onRoster ? "/staff" : "/admin";
  const setting = await getQrSetting();
  if (!setting.enabled) {
    return (
      <QrStaffFrame title="Kitchen display" back={back}>
        <p className="text-sm text-muted-foreground">QR ordering is off.</p>
      </QrStaffFrame>
    );
  }
  // The stamp is read first, so a change made while the page loads makes the next check reload it.
  const version = await qrBoardVersion();
  const [open, sections] = await Promise.all([getOpenOrders(), sectionNames()]);
  const toPrepare = open.filter((o) => o.status !== "ready");
  const ready = open.filter((o) => o.status === "ready");
  return (
    <QrStaffFrame title="Kitchen display" back={back}>
      <QrLive version={version} />
      <p className="text-sm text-muted-foreground" data-testid="qr-kitchen-summary">
        {toPrepare.length} to prepare · {ready.length} ready and waiting to be handed over. Updates by itself.
      </p>
      {toPrepare.length === 0 ? (
        <p className="rounded-2xl border border-dashed p-8 text-center text-muted-foreground">No QR orders to prepare.</p>
      ) : (
        <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {toPrepare.map((o) => (
            <QrOrderCard key={o.id} order={o} caps={caps} sections={sections} kitchen />
          ))}
        </ul>
      )}
      {ready.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-sm font-medium text-muted-foreground">Ready</h2>
          <ul className="flex flex-wrap gap-2">
            {ready.map((o) => (
              <li key={o.id} className="rounded-xl border border-green-600/60 px-3 py-1 font-semibold tabular-nums">
                #{o.number}
              </li>
            ))}
          </ul>
        </section>
      )}
    </QrStaffFrame>
  );
}
