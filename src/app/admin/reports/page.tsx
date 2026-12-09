import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { AlertTriangle, ArrowRight, Download } from "lucide-react";
import { DateInput, FilterForm, SectionSelect } from "@/components/filters";
import { PageHeader } from "@/components/page-header";
import { StatusBadge } from "@/components/status-badge";
import { buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { requireAdmin } from "@/lib/auth/dal";
import { dayStatus } from "@/lib/constants";
import { getSections } from "@/lib/data/sections";
import { getEntriesWithItems, getEntrySummaries, type Entry } from "@/lib/data/stock";
import { getVistaSheets } from "@/lib/data/vista";
import { UPLOAD_SHEETS } from "@/lib/vista-sheet";
import { VistaSheets } from "../vista-sheets";
import { eachDay, formatDate, formatDateTime, MAX_RANGE_DAYS } from "@/lib/dates";
import { formatQuantity, reductionOf } from "@/lib/quantity";
import { one, parseRange, toQuery } from "@/lib/search-params";

export const metadata: Metadata = { title: "Stock reports" };

export default function ReportsPage({ searchParams }: PageProps<"/admin/reports">) {
  return (
    <>
      <PageHeader title="Stock Reports" description="Date-wise opening and closing counts for every section." />
      <Suspense fallback={<Skeleton className="h-[420px] rounded-2xl" />}>
        <Reports searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function Reports({ searchParams }: Pick<PageProps<"/admin/reports">, "searchParams">) {
  await requireAdmin();
  const sp = await searchParams;
  const { from, to, clamped } = parseRange(sp);
  const sections = await getSections();
  const selected = sections.find((s) => s.slug === one(sp.section));
  const shown = selected ? [selected] : sections;
  const singleDay = from === to;

  // The Vista sheets are per day: the report's date, or the last day of a range.
  const [summaries, detailed, vistaSheets] = await Promise.all([
    getEntrySummaries(from, to, selected?.id),
    singleDay ? getEntriesWithItems(from, to, selected ? [selected.id] : undefined) : Promise.resolve([] as Entry[]),
    getVistaSheets(to, [...UPLOAD_SHEETS]),
  ]);
  const key = (date: string, sectionId: string) => `${date}|${sectionId}`;
  const byKey = new Map(summaries.map((s) => [key(s.businessDate, s.sectionId), s]));
  const days = eachDay(from, to).reverse();
  const rows = days.flatMap((date) => shown.map((section) => ({ date, section, summary: byKey.get(key(date, section.id)) })));
  const missing = rows.filter((r) => r.summary?.status !== "COMPLETED").length;
  const unclosed = rows.filter((r) => dayStatus(r.summary) === "COMPLETED").length;
  const exportQuery = toQuery({ from, to, section: selected?.slug });

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <FilterForm>
          <DateInput name="from" label="From" value={from} />
          <DateInput name="to" label="To" value={to} />
          <SectionSelect sections={sections} value={selected?.slug} />
        </FilterForm>
        <a href={`/api/admin/export${exportQuery}`} className={buttonVariants({ size: "lg" })}>
          <Download /> Download Excel
        </a>
      </div>

      {clamped && (
        <p className="flex items-center gap-2 rounded-lg border border-warning/30 bg-warning/10 p-3 text-sm text-warning">
          <AlertTriangle className="size-4" /> Ranges are limited to {MAX_RANGE_DAYS} days; showing the last {MAX_RANGE_DAYS} days up to {formatDate(to)}.
        </p>
      )}

      <div className="flex flex-wrap gap-x-6 gap-y-1 text-sm text-muted-foreground">
        <span>
          {formatDate(from)}
          {singleDay ? "" : ` → ${formatDate(to)}`} · {selected ? selected.name : "All sections"}
        </span>
        <span>
          {rows.length - missing} of {rows.length} counts submitted
          {missing > 0 && <span className="text-warning"> · {missing} pending or incomplete</span>}
          {unclosed > 0 && <span className="text-primary"> · {unclosed} not closed yet</span>}
        </span>
      </div>

      <VistaSheets date={to} sheets={vistaSheets} />
      {!singleDay && (
        <p className="-mt-2 text-xs text-muted-foreground">
          The Vista sheet is for one day ({formatDate(to)}, the last day shown). Set From and To to the same date for another day.
        </p>
      )}

      <div className="overflow-x-auto rounded-2xl border bg-card">
        <table className="w-full min-w-[860px] text-sm">
          <thead className="text-xs text-muted-foreground">
            <tr className="border-b">
              <th className="px-4 py-2.5 text-left font-medium">Date</th>
              <th className="px-4 py-2.5 text-left font-medium">Section</th>
              <th className="px-4 py-2.5 text-left font-medium">Status</th>
              <th className="px-4 py-2.5 text-left font-medium">Opening</th>
              <th className="px-4 py-2.5 text-left font-medium">Closing</th>
              <th className="px-4 py-2.5 text-right font-medium">Products</th>
              <th className="px-4 py-2.5" />
            </tr>
          </thead>
          <tbody className="divide-y">
            {rows.map(({ date, section, summary }) => {
              const status = dayStatus(summary);
              return (
                <tr key={`${date}-${section.id}`} className={status === "PENDING" ? "text-muted-foreground" : undefined}>
                  <td className="px-4 py-2.5 whitespace-nowrap tabular-nums">{formatDate(date)}</td>
                  <td className="px-4 py-2.5 font-medium text-foreground">{section.name}</td>
                  <td className="px-4 py-2.5">
                    <StatusBadge status={status} label={status === "PENDING" ? "Missing" : undefined} />
                  </td>
                  <td className="px-4 py-2.5">
                    <Who
                      name={summary?.openingStaffName}
                      at={summary?.openingSubmittedAt}
                      missing={summary ? "Not counted (optional)" : undefined}
                    />
                  </td>
                  <td className="px-4 py-2.5">
                    <Who name={summary?.status === "COMPLETED" ? summary.closingStaffName : null} at={summary?.closingSubmittedAt} />
                  </td>
                  <td className="px-4 py-2.5 text-right tabular-nums">{summary?.itemCount ?? "—"}</td>
                  <td className="px-4 py-2.5 text-right">
                    {summary && (
                      <Link href={`/admin/reports/${summary.id}`} className={buttonVariants({ variant: "ghost", size: "sm" })}>
                        View <ArrowRight />
                      </Link>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {singleDay && (
        <section className="space-y-3">
          <h2 className="text-lg font-semibold">Product-wise counts · {formatDate(from)}</h2>
          <div className="grid gap-4 lg:grid-cols-2">
            {shown.map((section) => (
              <ProductTable key={section.id} name={section.name} entry={detailed.find((e) => e.sectionId === section.id)} />
            ))}
          </div>
        </section>
      )}
    </>
  );
}

function Who({ name, at, missing }: { name?: string | null; at?: Date | null; missing?: string }) {
  if (!name) return <span className={missing ? "text-xs text-muted-foreground" : "text-xs text-warning"}>{missing ?? "Not submitted"}</span>;
  return (
    <span className="block leading-tight">
      <span className="text-foreground">{name}</span>
      <span className="block text-xs text-muted-foreground">{formatDateTime(at)}</span>
    </span>
  );
}

function ProductTable({ name, entry }: { name: string; entry?: Entry }) {
  return (
    <div className="overflow-hidden rounded-2xl border bg-card">
      <div className="flex items-center justify-between border-b px-4 py-3">
        <h3 className="font-semibold">{name}</h3>
        {entry ? (
          <Link href={`/admin/reports/${entry.id}`} className="text-xs text-primary hover:underline">
            Details & corrections
          </Link>
        ) : null}
      </div>
      {!entry ? (
        <p className="p-6 text-center text-sm text-warning">No stock count submitted for this date.</p>
      ) : (
        <table className="w-full text-sm">
          <thead className="text-xs text-muted-foreground">
            <tr className="border-b">
              <th className="px-4 py-2 text-left font-medium">Product</th>
              <th className="px-4 py-2 text-right font-medium">Opening</th>
              <th className="px-4 py-2 text-right font-medium">Closing</th>
              <th className="px-4 py-2 text-right font-medium">Reduction</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {entry.items.map((i) => (
              <tr key={i.id}>
                <td className="px-4 py-2">
                  {i.productName} {i.unit && <span className="text-xs text-muted-foreground">({i.unit})</span>}
                </td>
                <td className="px-4 py-2 text-right tabular-nums">
                  {formatQuantity(i.opening)}
                  {i.adjustment !== 0 && <span className="text-xs text-muted-foreground"> {i.adjustment > 0 ? "+" : ""}{formatQuantity(i.adjustment)}</span>}
                </td>
                <td className="px-4 py-2 text-right font-medium tabular-nums">
                  {i.closing === null ? <span className="text-warning">Pending</span> : formatQuantity(i.closing)}
                </td>
                <td className="px-4 py-2 text-right tabular-nums text-primary">
                  {formatQuantity(reductionOf(i.opening, i.closing, i.adjustment))}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
