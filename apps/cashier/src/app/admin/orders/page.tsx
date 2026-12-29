import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { MonitorPlay } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { PauseOrdering } from "@/components/qr/pause-ordering";
import { QrLive } from "@/components/qr/qr-live";
import { QrOffNote } from "@/components/qr/qr-off-note";
import { PrintersButton, TicketTools } from "@/components/qr/ticket-tools";
import { TableSkeleton } from "@/components/skeletons";
import { qrCaps, requireOrderOffice } from "@/lib/auth/qr";
import { can } from "@/lib/permissions";
import { ticketJobs } from "@/lib/qr/ticket";
import { parseDate } from "@/lib/search-params";
import { getBusinessDate } from "@kg/core/dates";
import { getDayOrders, getLeftOpen, qrBoardVersion, sectionNames } from "@kg/qr/orders";
import { getQrSetting } from "@kg/qr/qr-setting";
import { qrSections } from "@kg/qr/section-people";
import { buttonVariants } from "@kg/ui/button";
import { RefundsDue } from "@/components/qr/refunds-due";
import { getRefundsDue, getRefundsGiven } from "@kg/qr/refunds";
import { OrdersDayNav } from "./orders-day-nav";
import { OrdersList } from "./orders-list";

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
  const session = await requireOrderOffice();
  const setting = await getQrSetting();
  if (!setting.enabled) return <QrOffNote canOpenSettings={can(session.access, "settings", "EDIT")} />;
  const today = getBusinessDate();
  const date = parseDate((await searchParams).date, today);
  const isToday = date === today;
  // The stamp is read first, so a change made while the page loads makes the next check reload it.
  const version = isToday ? await qrBoardVersion() : null;
  const [day, left, names, sections, due, given] = await Promise.all([
    getDayOrders(date),
    isToday ? getLeftOpen() : [],
    sectionNames(),
    qrSections(),
    getRefundsDue(),
    getRefundsGiven(),
  ]);
  // Orders of earlier days nobody finished stay in today's queue until the office delivers or cancels them.
  const orders = [...day, ...left];
  const active = orders.filter((o) => o.status !== "served" && o.status !== "cancelled").length;
  const caps = qrCaps(session);
  const pause = isToday && setting.guestsCanOrder && <PauseOrdering paused={setting.paused} note={setting.pauseNote} canPause={caps.changes} />;
  const body = (
    <div className="space-y-4">
      {version !== null && <QrLive version={version} background />}
      <div className="flex flex-wrap items-center gap-2 sm:gap-3">
        <OrdersDayNav date={date} today={today} />
        {isToday && (
          <span
            className="inline-flex items-center gap-1.5 rounded-full border border-primary/40 bg-primary/10 px-3 py-1 text-xs font-bold text-primary"
            data-testid="qr-active-count"
          >
            <span className="size-2 animate-pulse rounded-full bg-primary" aria-hidden /> {active} active in queue
          </span>
        )}
        <div className="flex flex-wrap items-center gap-2 sm:ml-auto">
          {isToday && (
            <Link href="/staff/orders" className={buttonVariants({ variant: "outline", size: "lg" })} data-testid="qr-staff-screen">
              <MonitorPlay /> Staff screen
            </Link>
          )}
          {caps.changes && <PrintersButton />}
          {!setting.paused && pause}
        </div>
      </div>
      {setting.paused && pause}
      <RefundsDue due={due} given={given} canGive={caps.changes} />
      {left.length > 0 && (
        <p className="rounded-2xl border border-amber-400 bg-amber-50 p-4 text-sm font-medium text-amber-900" data-testid="qr-left-open">
          {left.length === 1 ? "1 order of an earlier day was" : `${left.length} orders of earlier days were`} never finished. Find out what happened, then mark
          each one delivered or cancel it. They are first in the active queue.
        </p>
      )}
      <OrdersList key={date} day={date} orders={orders} caps={caps} sections={names} today={isToday} pickupStep={setting.pickupStep} />
    </div>
  );
  return caps.changes ? (
    <TicketTools jobs={ticketJobs(orders, null, names, setting.hideGuest)} sections={sections}>
      {body}
    </TicketTools>
  ) : (
    body
  );
}
