import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ArrowRight, ChevronLeft, ChevronRight, Download, FileSpreadsheet } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { StatusBadge } from "@/components/status-badge";
import { buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { requireAdmin } from "@/lib/auth/dal";
import { dayStatus } from "@/lib/constants";
import { COUNT_SHIFTS, SHIFT_LABEL } from "@/lib/count-shift";
import { getMovementsForDate, lastEntry, type Movement } from "@/lib/data/movements";
import { getSections } from "@/lib/data/sections";
import { formatQuantity } from "@/lib/quantity";
import { getEntrySummaries, type EntrySummary } from "@/lib/data/stock";
import { addDays, formatDateLong, formatTime, getBusinessDate } from "@/lib/dates";
import { one, parseDate, toQuery } from "@/lib/search-params";

export const metadata: Metadata = { title: "Stock reports" };

export default function ReportsPage({ searchParams }: PageProps<"/admin/reports">) {
  return (
    <>
      <PageHeader
        title="Stock Reports"
        description="Each day is closed twice: the morning shift in the evening, the evening shift at night. Upload the Vista reports for each and download the Stock Closing Sheet."
      />
      <Suspense fallback={<Skeleton className="h-[420px] rounded-2xl" />}>
        <Reports searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function Reports({ searchParams }: Pick<PageProps<"/admin/reports">, "searchParams">) {
  await requireAdmin();
  const sp = await searchParams;
  const today = getBusinessDate();
  // `from`/`to` are kept so older links (one day) still open.
  const date = parseDate(sp.date ?? one(sp.to) ?? sp.from, today);
  const [sections, summaries, movements] = await Promise.all([
    getSections(),
    getEntrySummaries(date, date),
    getMovementsForDate(date),
  ]);
  const receiptsOf = (sectionId: string, shift: string) =>
    movements.filter((m) => m.sectionId === sectionId && m.shift === shift);
  const entryOf = (sectionId: string, shift: string) =>
    summaries.find((s) => s.sectionId === sectionId && s.shift === shift);

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <form method="get" className="flex items-center gap-1.5" aria-label="Business date">
          <Link
            href={`/admin/reports${toQuery({ date: addDays(date, -1) })}`}
            className={buttonVariants({ variant: "outline", size: "icon-lg" })}
            aria-label="Previous day"
          >
            <ChevronLeft />
          </Link>
          <Input
            type="date"
            name="date"
            defaultValue={date}
            max={today}
            className="h-9 w-44"
            aria-label="Business date"
            required
          />
          <Link
            href={`/admin/reports${toQuery({ date: addDays(date, 1) })}`}
            className={buttonVariants({
              variant: "outline",
              size: "icon-lg",
              className: date >= today ? "pointer-events-none opacity-40" : undefined,
            })}
            aria-label="Next day"
            aria-disabled={date >= today}
          >
            <ChevronRight />
          </Link>
          <button type="submit" className={buttonVariants({ variant: "secondary", size: "lg" })}>
            Show
          </button>
        </form>
        <h2 className="text-lg font-semibold">
          {formatDateLong(date)}
          {date === today && <span className="ml-2 text-sm font-normal text-muted-foreground">Today</span>}
        </h2>
      </div>

      <Link
        href={`/admin/closing${toQuery({ date })}`}
        className="flex items-center justify-between gap-3 rounded-2xl border border-primary/30 bg-primary/5 p-4 hover:bg-primary/10"
        data-testid="closing-link"
      >
        <span className="flex items-center gap-3">
          <FileSpreadsheet className="size-5 text-primary" />
          <span>
            <span className="block font-medium">Stock Closing</span>
            <span className="block text-sm text-muted-foreground">
              Vista reports, physical closing, shortage and excess for this day, with download and lock.
            </span>
          </span>
        </span>
        <ArrowRight className="size-4 shrink-0 text-primary" />
      </Link>

      <section className="space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-lg font-semibold">Counts</h2>
          <a
            href={`/api/admin/export${toQuery({ from: date, to: date })}`}
            className="inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline"
          >
            <Download className="size-4" /> Counts as Excel
          </a>
        </div>
        <div className="overflow-x-auto rounded-2xl border bg-card">
          <table className="w-full min-w-[560px] text-sm">
            <thead className="text-xs text-muted-foreground">
              <tr className="border-b">
                <th className="px-4 py-2.5 text-left font-medium">Section</th>
                {COUNT_SHIFTS.map((s) => (
                  <th key={s} className="px-4 py-2.5 text-left font-medium">
                    {SHIFT_LABEL[s]} closing
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y">
              {sections.map((section) => (
                <tr key={section.id}>
                  <td className="px-4 py-3 font-medium">{section.name}</td>
                  {COUNT_SHIFTS.map((s) => (
                    <td key={s} className="px-4 py-3">
                      <CountCell entry={entryOf(section.id, s)} />
                      <ReceiptsLine movements={receiptsOf(section.id, s)} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <RangeExport date={date} />
      </section>
    </>
  );
}

function CountCell({ entry }: { entry?: EntrySummary }) {
  const status = dayStatus(entry);
  if (!entry) return <StatusBadge status="PENDING" label="Not counted" />;
  const done = entry.status === "COMPLETED";
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <StatusBadge status={status} />
      {done && (
        <span className="text-xs text-muted-foreground">
          {entry.closingStaffName} · {formatTime(entry.closingSubmittedAt)}
        </span>
      )}
      <Link href={`/admin/reports/${entry.id}`} className="inline-flex items-center gap-0.5 text-xs font-medium text-primary hover:underline">
        View <ArrowRight className="size-3" />
      </Link>
    </div>
  );
}

function ReceiptsLine({ movements }: { movements: Movement[] }) {
  if (movements.length === 0)
    return <p className="mt-1 text-xs text-muted-foreground">Receipt & Rejection: none entered</p>;
  const last = lastEntry(movements)!;
  const receipts = movements.filter((m) => m.receipt).length;
  const rejections = movements.filter((m) => m.rejection).length;
  return (
    <details className="mt-1 text-xs">
      <summary className="cursor-pointer text-muted-foreground hover:text-foreground">
        Receipt {receipts} · Rejection {rejections} products · {last.by} {formatTime(last.at)}
      </summary>
      <table className="mt-1 w-full max-w-sm">
        <thead className="text-muted-foreground">
          <tr>
            <th className="py-0.5 text-left font-medium">Product</th>
            <th className="py-0.5 text-right font-medium">Receipt</th>
            <th className="py-0.5 text-right font-medium">Rejection</th>
          </tr>
        </thead>
        <tbody>
          {movements
            .toSorted((a, b) => a.productName.localeCompare(b.productName))
            .map((m) => (
              <tr key={m.productId}>
                <td className="py-0.5">{m.productName}</td>
                <td className="py-0.5 text-right tabular-nums">{formatQuantity(m.receipt)}</td>
                <td className="py-0.5 text-right tabular-nums">{formatQuantity(m.rejection)}</td>
              </tr>
            ))}
        </tbody>
      </table>
    </details>
  );
}

/** Counts of several days as one Excel file. */
function RangeExport({ date }: { date: string }) {
  return (
    <details className="text-sm">
      <summary className="cursor-pointer text-muted-foreground hover:text-foreground">
        Export counts for several days
      </summary>
      <form method="get" action="/api/admin/export" className="mt-2 flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
          From <Input type="date" name="from" defaultValue={addDays(date, -6)} className="h-9 w-40" required />
        </label>
        <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
          To <Input type="date" name="to" defaultValue={date} className="h-9 w-40" required />
        </label>
        <button type="submit" className={buttonVariants({ variant: "outline" })}>
          <Download /> Download Excel
        </button>
      </form>
    </details>
  );
}
