import type { Metadata } from "next";
import { Suspense } from "react";
import { QrOrderCard } from "@/components/qr/order-card";
import { KitchenTools } from "@/components/qr/kitchen-tools";
import { OrderSound } from "@/components/qr/order-sound";
import { PauseOrdering } from "@/components/qr/pause-ordering";
import { QrLive } from "@/components/qr/qr-live";
import { SectionTabs } from "@/components/qr/section-tabs";
import { QrStaffFrame } from "@/components/qr/staff-frame";
import { CardGridSkeleton } from "@/components/skeletons";
import { qrCaps, requireQrStaff } from "@/lib/auth/qr";
import { getQrSetting } from "@kg/qr/qr-setting";
import { getOpenOrders, qrBoardVersion, sectionNames } from "@kg/qr/orders";
import { kitchenCards } from "@kg/qr/routing";
import { sectionChoice } from "@/lib/qr/section-choice";
import { ticketJobs } from "@/lib/qr/ticket";

export const metadata: Metadata = { title: "Kitchen display" };

export default function KitchenPage() {
  return (
    <Suspense fallback={<CardGridSkeleton />}>
      <Kitchen />
    </Suspense>
  );
}

/**
 * New and in-progress QR orders, oldest first, for whoever prepares them: the items of the
 * section picked (the person's own today to start with). Refreshes, rings and prints by itself.
 */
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
  const [open, names, { sections, section }] = await Promise.all([getOpenOrders(), sectionNames(), sectionChoice(session)]);
  const cards = kitchenCards(open, section);
  const toPrepare = cards.filter((c) => c.status !== "ready");
  const ready = cards.filter((c) => c.status === "ready");
  const waiting = cards.filter((c) => c.status === "placed").map((c) => `${c.order.id}:${c.partNo ?? 0}`);
  return (
    <QrStaffFrame title="Kitchen display" back={back}>
      <QrLive version={version} background />
      <SectionTabs sections={sections} section={section} />
      {setting.paused && <PauseOrdering paused note={setting.pauseNote} canPause={caps.prepares || caps.handsOver || caps.manages} />}
      <KitchenTools
        jobs={ticketJobs(open, section, names)}
        sections={sections}
        tools={
          <>
            <OrderSound keys={waiting} what="NEW ORDER" repeat />
            {!setting.paused && <PauseOrdering paused={false} note={null} canPause={caps.prepares || caps.handsOver || caps.manages} />}
          </>
        }
      >
        <p className="text-sm text-muted-foreground" data-testid="qr-kitchen-summary">
          {toPrepare.length} to prepare · {ready.length} ready and waiting to be handed over. Updates by itself.
        </p>
        {toPrepare.length === 0 ? (
          <p className="rounded-2xl border border-dashed p-8 text-center text-muted-foreground">No QR orders to prepare.</p>
        ) : (
          <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {toPrepare.map((c) => (
              <QrOrderCard key={`${c.order.id}:${c.partNo}`} order={c.order} partNo={c.partNo} caps={caps} sections={names} kitchen />
            ))}
          </ul>
        )}
        {ready.length > 0 && (
          <section className="space-y-2">
            <h2 className="text-sm font-medium text-muted-foreground">Ready</h2>
            <ul className="flex flex-wrap gap-2">
              {ready.map((c) => (
                <li key={`${c.order.id}:${c.partNo}`} className="rounded-xl border border-green-600/60 px-3 py-1 font-semibold tabular-nums">
                  #{c.order.number}
                </li>
              ))}
            </ul>
          </section>
        )}
      </KitchenTools>
    </QrStaffFrame>
  );
}
