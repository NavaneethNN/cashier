import type { Metadata } from "next";
import { Suspense } from "react";
import { OrdersBoard } from "@/components/qr/orders-board";
import { QrLive } from "@/components/qr/qr-live";
import { QrStaffFrame } from "@/components/qr/staff-frame";
import { CardGridSkeleton } from "@/components/skeletons";
import { requireOrders } from "@/lib/auth/qr";
import { qrBoardVersion } from "@kg/qr/orders";
import { getQrSetting } from "@kg/qr/qr-setting";

export const metadata: Metadata = { title: "Orders" };

export default function StaffOrdersPage() {
  return (
    <Suspense fallback={<CardGridSkeleton />}>
      <StaffOrders />
    </Suspense>
  );
}

/** QR orders for people on duty: what their role's Orders permission allows. Refreshes by itself. */
async function StaffOrders() {
  const session = await requireOrders();
  const back = session.access.onRoster ? "/staff" : "/admin";
  const setting = await getQrSetting();
  if (!setting.enabled) {
    return (
      <QrStaffFrame back={back} name={session.fullName}>
        <p className="text-sm text-muted-foreground">QR ordering is off.</p>
      </QrStaffFrame>
    );
  }
  // The stamp is read first, so a change made while the page loads makes the next check reload it.
  const version = await qrBoardVersion();
  return (
    <>
      <QrLive version={version} background />
      <OrdersBoard session={session} setting={setting} back={back} />
    </>
  );
}
