import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ArrowRight, CircleAlert, Download, FileSpreadsheet } from "lucide-react";
import { DateInput, FilterForm } from "@/components/filters";
import { PageHeader } from "@/components/page-header";
import { CloseDayButton, CloseEntryButton } from "@/components/close-stock-buttons";
import { StatusBadge } from "@/components/status-badge";
import { buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { requireAdmin } from "@/lib/auth/dal";
import { dayStatus } from "@/lib/constants";
import { getCountableCounts } from "@/lib/data/products";
import { getSections } from "@/lib/data/sections";
import { getEntrySummaries, type EntrySummary } from "@/lib/data/stock";
import { getVistaSheets } from "@/lib/data/vista";
import type { FilledVistaSheet } from "@/lib/vista-sheet";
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
  const [sections, summaries, counts, vistaSheets] = await Promise.all([
    getSections(),
    getEntrySummaries(date, date),
    getCountableCounts(),
    getVistaSheets(date),
  ]);
  const bySection = new Map(summaries.map((s) => [s.sectionId, s]));
  const closed = summaries.filter((s) => s.closedAt).length;
  const awaitingClose = summaries.filter((s) => dayStatus(s) === "COMPLETED").length;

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
        <div className="flex flex-wrap gap-2">
          {awaitingClose > 0 && <CloseDayButton date={date} count={awaitingClose} />}
          <a
            href={`/api/admin/export${toQuery({ from: date, to: date })}`}
            className={buttonVariants({ size: "lg", variant: awaitingClose > 0 ? "outline" : "default" })}
          >
            <Download /> Download Excel
          </a>
        </div>
      </div>

      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lg font-semibold">{formatDateLong(date)}</h2>
        <p className="text-sm text-muted-foreground">
          {closed} of {sections.length} sections closed
          {awaitingClose > 0 && <span className="text-primary"> · {awaitingClose} waiting for you to close</span>}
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

      <VistaSheets date={date} sheets={vistaSheets} />
    </>
  );
}

/** Download of the Vista "Stock Closing Sheet" with Physical Closing filled from the staff counts. */
function VistaSheets({ date, sheets }: { date: string; sheets: FilledVistaSheet[] }) {
  const allReady = sheets.every((s) => s.ready);
  return (
    <section className="rounded-2xl border bg-card p-4" data-testid="vista-sheets">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-base font-semibold">
            <FileSpreadsheet className="size-4 text-primary" /> Vista Stock Closing Sheet
          </h2>
          <p className="text-sm text-muted-foreground">
            Physical Closing is filled from the staff closing counts; Lobby and Lounge are added together. The other columns are
            left empty for the Vista figures.
          </p>
        </div>
        {allReady ? (
          <a href={`/api/admin/vista${toQuery({ date })}`} className={buttonVariants({ size: "lg" })}>
            <Download /> Download all sheets
          </a>
        ) : (
          <span className={buttonVariants({ size: "lg", variant: "outline", className: "pointer-events-none opacity-50" })} aria-disabled>
            <Download /> Download all sheets
          </span>
        )}
      </div>

      <ul className="mt-4 divide-y rounded-xl border">
        {sheets.map((sheet) => (
          <li key={sheet.key} className="flex items-center justify-between gap-3 p-3" data-testid={`vista-${sheet.key}`}>
            <div className="min-w-0 flex-1 space-y-0.5">
              <p className="font-medium">{sheet.title}</p>
              {sheet.ready ? (
                <p className="text-xs text-muted-foreground">
                  Closing by {sheet.staffNames.join(", ") || "—"}
                  {" · "}
                  {sheet.rows.length - sheet.notCounted.length} of {sheet.rows.length} products filled
                </p>
              ) : (
                <p className="text-xs text-muted-foreground">Waiting for the closing count: {sheet.waitingFor.join(", ")}</p>
              )}
              {sheet.ready && sheet.notClosed.length > 0 && (
                <p className="text-xs text-primary">Not closed yet ({sheet.notClosed.join(", ")}): staff may still edit the count.</p>
              )}
              {sheet.notCounted.length > 0 && (
                <p className="flex items-start gap-1 text-xs text-muted-foreground">
                  <CircleAlert className="mt-0.5 size-3 shrink-0" /> Left empty (not counted): {sheet.notCounted.join(", ")}
                </p>
              )}
              {sheet.notOnSheet.length > 0 && (
                <p className="flex items-start gap-1 text-xs text-muted-foreground">
                  <CircleAlert className="mt-0.5 size-3 shrink-0" /> Counted but not on the Vista sheet: {sheet.notOnSheet.join(", ")}
                </p>
              )}
            </div>
            {sheet.ready ? (
              <a
                href={`/api/admin/vista${toQuery({ date, sheet: sheet.key })}`}
                className={buttonVariants({ variant: "outline" })}
              >
                <Download /> Download
              </a>
            ) : (
              <span className={buttonVariants({ variant: "outline", className: "pointer-events-none opacity-50" })} aria-disabled>
                <Download /> Download
              </span>
            )}
          </li>
        ))}
      </ul>
    </section>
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
  const status = dayStatus(summary);
  const closingDone = status === "COMPLETED" || status === "CLOSED";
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
          label="Opening (optional)"
          counted={summary?.openingSubmittedAt ? summary.itemCount : 0}
          total={total}
          by={summary?.openingStaffName}
          at={summary?.openingSubmittedAt}
          missing={summary ? "Not counted — closing alone is enough" : "Optional"}
        />
        <Step
          label="Closing"
          counted={closingDone ? summary!.closedCount : 0}
          total={total}
          by={closingDone ? summary?.closingStaffName : null}
          at={closingDone ? summary?.closingSubmittedAt : null}
        />
      </div>

      <div className="mt-auto" />
      {status === "COMPLETED" && <CloseEntryButton entryId={summary!.id} sectionName={name} className="mt-4 w-full" />}
      <Link
        href={summary ? `/admin/reports/${summary.id}` : `/admin/reports${toQuery({ from: date, to: date, section: slug })}`}
        className={buttonVariants({ variant: "outline", className: status === "COMPLETED" ? "mt-2 w-full" : "mt-4 w-full" })}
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
  missing = "Not submitted",
}: {
  label: string;
  counted: number;
  total: number;
  by?: string | null;
  at?: Date | null;
  /** What to say when nothing is submitted. */
  missing?: string;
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
          missing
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
