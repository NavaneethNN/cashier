import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ArrowRight, Download } from "lucide-react";
import { DateInput, FilterForm } from "@/components/filters";
import { PageHeader } from "@/components/page-header";
import { StatusBadge } from "@/components/status-badge";
import { buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { requireAdmin } from "@/lib/auth/dal";
import type { DayStatus } from "@/lib/constants";
import { getCountableCounts } from "@/lib/data/products";
import { getSections } from "@/lib/data/sections";
import { getEntrySummaries, type EntrySummary } from "@/lib/data/stock";
import { formatDateLong, formatDateTime, getBusinessDate } from "@/lib/dates";
import { parseDate, toQuery } from "@/lib/search-params";

export const metadata: Metadata = { title: "Admin dashboard" };

export default function AdminDashboardPage({ searchParams }: PageProps<"/admin">) {
  return (
    <>
      <PageHeader title="Dashboard" description="Opening and closing count status for every section." />
      <Suspense fallback={<CardsSkeleton />}>
        <Dashboard searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function Dashboard({ searchParams }: Pick<PageProps<"/admin">, "searchParams">) {
  await requireAdmin();
  const today = getBusinessDate();
  const date = parseDate((await searchParams).date, today);
  const [sections, summaries, counts] = await Promise.all([getSections(), getEntrySummaries(date, date), getCountableCounts()]);
  const bySection = new Map(summaries.map((s) => [s.sectionId, s]));
  const done = summaries.filter((s) => s.status === "COMPLETED").length;

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <FilterForm>
          <DateInput name="date" label="Business date" value={date} />
          {date !== today && (
            <Link href="/admin" className={buttonVariants({ variant: "ghost", size: "lg" })}>
              Today
            </Link>
          )}
        </FilterForm>
        <a href={`/api/admin/export${toQuery({ from: date, to: date })}`} className={buttonVariants({ size: "lg" })}>
          <Download /> Download Excel
        </a>
      </div>

      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lg font-semibold">{formatDateLong(date)}</h2>
        <p className="text-sm text-muted-foreground">
          {done} of {sections.length} sections fully completed
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {sections.map((section) => (
          <SectionCard
            key={section.id}
            name={section.name}
            slug={section.slug}
            isActive={section.isActive}
            date={date}
            summary={bySection.get(section.id)}
            productCount={counts.get(section.id) ?? 0}
          />
        ))}
      </div>
    </>
  );
}

function SectionCard({
  name,
  slug,
  isActive,
  date,
  summary,
  productCount,
}: {
  name: string;
  slug: string;
  isActive: boolean;
  date: string;
  summary?: EntrySummary;
  productCount: number;
}) {
  const status: DayStatus = summary?.status === "COMPLETED" ? "COMPLETED" : summary ? "OPENING_COMPLETED" : "PENDING";
  // Once opened, the count covers the products snapshotted at opening time.
  const total = summary ? summary.itemCount : productCount;
  return (
    <article className="flex flex-col rounded-2xl border bg-card p-4">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h3 className="text-base font-semibold">{name}</h3>
          <p className="text-xs text-muted-foreground">
            {productCount} active product{productCount === 1 ? "" : "s"}
            {!isActive && " · section inactive"}
          </p>
        </div>
        <StatusBadge status={status} />
      </div>

      <div className="mt-4 space-y-3">
        <Step
          label="Opening"
          counted={summary ? summary.itemCount : 0}
          total={total}
          by={summary?.openingStaffName}
          at={summary?.openingSubmittedAt}
        />
        <Step
          label="Closing"
          counted={status === "COMPLETED" ? summary!.closedCount : 0}
          total={total}
          by={status === "COMPLETED" ? summary?.closingStaffName : null}
          at={status === "COMPLETED" ? summary?.closingSubmittedAt : null}
        />
      </div>

      <Link
        href={summary ? `/admin/reports/${summary.id}` : `/admin/reports${toQuery({ from: date, to: date, section: slug })}`}
        className={buttonVariants({ variant: "outline", className: "mt-4 w-full" })}
      >
        {summary ? "View count" : "View report"} <ArrowRight />
      </Link>
    </article>
  );
}

function Step({
  label,
  counted,
  total,
  by,
  at,
}: {
  label: string;
  counted: number;
  total: number;
  by?: string | null;
  at?: Date | null;
}) {
  const pct = total ? Math.round((counted / total) * 100) : 0;
  return (
    <div className="space-y-1.5">
      <div className="flex justify-between text-sm">
        <span className="font-medium">{label}</span>
        <span className="tabular-nums text-muted-foreground">
          {counted}/{total}
        </span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-muted">
        <div className={pct === 100 ? "h-full bg-success" : "h-full bg-primary"} style={{ width: `${pct}%` }} />
      </div>
      <p className="truncate text-xs text-muted-foreground">
        {by ? (
          <>
            <span className="text-foreground">{by}</span> · {formatDateTime(at)}
          </>
        ) : (
          "Not submitted"
        )}
      </p>
    </div>
  );
}

function CardsSkeleton() {
  return (
    <div className="space-y-4">
      <Skeleton className="h-16 w-full max-w-md rounded-xl" />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} className="h-64 rounded-2xl" />
        ))}
      </div>
    </div>
  );
}
