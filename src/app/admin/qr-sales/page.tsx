import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Download } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { QrLive } from "@/components/qr/qr-live";
import { QrOffNote } from "@/components/qr/qr-off-note";
import { TableSkeleton } from "@/components/skeletons";
import { buttonVariants } from "@/components/ui/button";
import { requirePermission } from "@/lib/auth/dal";
import { formatRupees } from "@/lib/cash";
import { getQrSetting } from "@/lib/data/qr-setting";
import { getBusinessDate } from "@/lib/dates";
import { can } from "@/lib/permissions";
import { qrBoardVersion } from "@/lib/qr/orders";
import { type Count, getQrDayReport } from "@/lib/qr/report";
import { parseDate } from "@/lib/search-params";
import { OrdersDayNav } from "../orders/orders-day-nav";

export const metadata: Metadata = { title: "QR sales" };

export default function QrSalesPage({ searchParams }: PageProps<"/admin/qr-sales">) {
  return (
    <>
      <PageHeader title="QR sales" description="The day's QR orders by item, stock product, payment, screen and hour, and how long orders took." />
      <Suspense fallback={<TableSkeleton rows={6} columns={3} />}>
        <Sales searchParams={searchParams} />
      </Suspense>
    </>
  );
}

const mins = (m: number | null) => (m === null ? "—" : `${m} min`);

async function Sales({ searchParams }: Pick<PageProps<"/admin/qr-sales">, "searchParams">) {
  const session = await requirePermission("qr_orders");
  const setting = await getQrSetting();
  if (!setting.enabled) return <QrOffNote canOpenSettings={can(session.access, "settings", "EDIT")} />;
  const today = getBusinessDate();
  const date = parseDate((await searchParams).date, today);
  const version = date === today ? await qrBoardVersion() : null;
  const r = await getQrDayReport(date);
  return (
    <div className="space-y-4" data-testid="qr-sales">
      {version !== null && <QrLive version={version} quietMs={30000} />}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <OrdersDayNav date={date} today={today} />
        <Link href={`/api/admin/qr-sales?date=${date}`} prefetch={false} className={buttonVariants({ variant: "outline", size: "sm" })} data-testid="qr-sales-export">
          <Download /> Excel
        </Link>
      </div>
      <dl className="grid gap-2 sm:grid-cols-4" data-testid="qr-sales-totals">
        <Stat label="Sales" value={formatRupees(r.salesPaise)} note={`${r.orders} orders${r.cancelled ? `, ${r.cancelled} cancelled` : ""}`} />
        <Stat label="Paid" value={formatRupees(r.paidPaise)} note={r.unpaidPaise ? `${formatRupees(r.unpaidPaise)} not paid yet` : "All paid"} />
        <Stat label="Still open" value={String(r.open)} note="Being made, ready or on the way" />
        <Stat label="Ready in" value={mins(r.prep.readyMedian)} note={r.prep.count ? `Usually; slowest ${mins(r.prep.readyMax)}. Served ${mins(r.prep.serveMedian)} after.` : "No finished orders yet"} />
      </dl>
      {r.orders === 0 ? (
        <p className="rounded-2xl border border-dashed p-8 text-center text-sm text-muted-foreground">No QR sales on this day.</p>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          <Panel title="Items">
            <Rows rows={r.items.map((i) => [i.name, `${i.quantity}`, formatRupees(i.paise)])} head={["Item", "Qty", "Amount"]} testid="qr-sales-items" />
          </Panel>
          <Panel title="Stock products used" note={r.unlinked.length ? `No product linked for: ${r.unlinked.join(", ")}` : undefined}>
            <Rows rows={r.products.map((p) => [p.name, `${p.quantity}`, p.unit])} head={["Product", "Qty", "Unit"]} testid="qr-sales-products" />
          </Panel>
          <Panel title="Payment">
            <CountRows rows={r.payments} testid="qr-sales-payments" />
          </Panel>
          <Panel title="Screens">
            <CountRows rows={r.screens} />
          </Panel>
          <Panel title="How guests got it">
            <CountRows rows={r.deliveries} />
          </Panel>
          <Panel title="By hour">
            <CountRows rows={r.hours} />
          </Panel>
          <Panel title="Made in">
            <Rows rows={r.sections.map((s) => [s.label, `${s.quantity} items`])} head={["Section", "Items"]} />
          </Panel>
          {r.takenBy.length > 0 && (
            <Panel title="Taken at the counter">
              <Rows rows={r.takenBy.map((p) => [p.name, p.method.toUpperCase(), `${p.orders}`, formatRupees(p.paise)])} head={["Person", "How", "Orders", "Amount"]} testid="qr-sales-taken" />
            </Panel>
          )}
        </div>
      )}
    </div>
  );
}

function Stat({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="rounded-2xl border bg-card p-3">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-lg font-semibold tabular-nums">{value}</dd>
      {note && <dd className="text-xs text-muted-foreground">{note}</dd>}
    </div>
  );
}

function Panel({ title, note, children }: { title: string; note?: string; children: React.ReactNode }) {
  return (
    <section className="space-y-2 rounded-2xl border bg-card p-4">
      <h2 className="font-semibold">{title}</h2>
      {children}
      {note && <p className="text-xs text-muted-foreground">{note}</p>}
    </section>
  );
}

function Rows({ head, rows, testid }: { head: string[]; rows: string[][]; testid?: string }) {
  if (rows.length === 0) return <p className="text-sm text-muted-foreground">None.</p>;
  return (
    <table className="w-full text-sm" data-testid={testid}>
      <thead>
        <tr className="text-left text-xs text-muted-foreground">
          {head.map((h, i) => (
            <th key={h} className={i > 0 ? "text-right font-normal" : "font-normal"}>
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.join("|")} className="border-t">
            {row.map((cell, i) => (
              <td key={i} className={i > 0 ? "py-1 text-right tabular-nums" : "py-1"}>
                {cell}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function CountRows({ rows, testid }: { rows: Count[]; testid?: string }) {
  return <Rows head={["", "Orders", "Amount"]} rows={rows.map((c) => [c.label, `${c.orders}`, formatRupees(c.paise)])} testid={testid} />;
}
