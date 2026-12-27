import type { Metadata } from "next";
import { Suspense } from "react";
import { PageHeader } from "@/components/page-header";
import { PermitProvider } from "@/components/permit";
import { QrOffNote } from "@/components/qr/qr-off-note";
import { QrOrderCard } from "@/components/qr/order-card";
import { PauseOrdering } from "@/components/qr/pause-ordering";
import { QrLive } from "@/components/qr/qr-live";
import { TableSkeleton } from "@/components/skeletons";
import { requirePermission } from "@/lib/auth/dal";
import { qrCaps } from "@/lib/auth/qr";
import { formatRupees } from "@kg/core/cash";
import { getQrSetting } from "@kg/qr/qr-setting";
import { getBusinessDate } from "@kg/core/dates";
import { can } from "@/lib/permissions";
import { PAID_VIA_LABEL, PAYMENT_METHODS, type PaidVia } from "@kg/qr/order-status";
import { getDayOrders, qrBoardVersion, sectionNames } from "@kg/qr/orders";
import { parseDate } from "@/lib/search-params";
import { OrdersDayNav } from "./orders-day-nav";

export const metadata: Metadata = { title: "Orders" };

export default function OrdersPage({ searchParams }: PageProps<"/admin/orders">) {
  return (
    <>
      <PageHeader title="Orders" description="QR orders of the day, where each stands and who handled it." />
      <Suspense fallback={<TableSkeleton rows={6} columns={4} />}>
        <Orders searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function Orders({ searchParams }: Pick<PageProps<"/admin/orders">, "searchParams">) {
  const session = await requirePermission("qr_orders");
  const setting = await getQrSetting();
  if (!setting.enabled) return <QrOffNote canOpenSettings={can(session.access, "settings", "EDIT")} />;
  const today = getBusinessDate();
  const date = parseDate((await searchParams).date, today);
  const version = date === today ? await qrBoardVersion() : null;
  const [orders, sections] = await Promise.all([getDayOrders(date), sectionNames()]);
  const caps = qrCaps(session);
  const live = orders.filter((o) => o.status !== "cancelled");
  const open = live.filter((o) => o.status !== "served");
  const paid = live.filter((o) => o.paid);
  const byMethod = ([...PAYMENT_METHODS, "online"] as PaidVia[]).map((m) => ({ m, total: paid.filter((o) => o.paymentMethod === m).reduce((n, o) => n + o.subtotalPaise, 0) }));
  return (
    <PermitProvider access={session.access} area="qr_orders">
      {version !== null && <QrLive version={version} quietMs={20000} />}
      <div className="space-y-4">
        <OrdersDayNav date={date} today={today} />
        {date === today && setting.guestsCanOrder && <PauseOrdering paused={setting.paused} note={setting.pauseNote} canPause={caps.manages} />}
        <dl className="grid gap-2 sm:grid-cols-4" data-testid="qr-orders-totals">
          <Stat label="Orders" value={`${live.length}${orders.length > live.length ? ` (+${orders.length - live.length} cancelled)` : ""}`} />
          <Stat label="Still open" value={String(open.length)} />
          <Stat label="Order value" value={formatRupees(live.reduce((n, o) => n + o.subtotalPaise, 0))} />
          <Stat label="Paid" value={byMethod.filter((b) => b.total > 0).map((b) => `${PAID_VIA_LABEL[b.m]} ${formatRupees(b.total)}`).join(" · ") || "—"} />
        </dl>
        {orders.length === 0 ? (
          <p className="rounded-2xl border border-dashed p-8 text-center text-sm text-muted-foreground">No QR orders on this day.</p>
        ) : (
          <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {orders.map((o) => (
              <QrOrderCard key={o.id} order={o} caps={can(session.access, "qr_orders", "EDIT") ? caps : { prepares: false, handsOver: false, takesPayments: false, manages: false }} sections={sections} />
            ))}
          </ul>
        )}
      </div>
    </PermitProvider>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl border bg-card p-3">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="font-semibold tabular-nums">{value}</dd>
    </div>
  );
}
