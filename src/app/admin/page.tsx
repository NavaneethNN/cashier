import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ArrowRight, Banknote, Download, FileSpreadsheet } from "lucide-react";
import { AutoRefresh } from "@/components/auto-refresh";
import { DateInput, FilterForm } from "@/components/filters";
import { PageHeader } from "@/components/page-header";
import { CloseDayButton, CloseEntryButton } from "@/components/close-stock-buttons";
import { StatusBadge } from "@/components/status-badge";
import { buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { CardGridSkeleton } from "@/components/skeletons";
import { CashStatusBadge } from "@/components/cash";
import { requireAdmin } from "@/lib/auth/dal";
import { getCashHome } from "@/lib/data/cash";
import { dayStatus } from "@/lib/constants";
import { COUNT_SHIFTS, type CountShift, SHIFT_LABEL } from "@/lib/count-shift";
import { getCountableCounts } from "@/lib/data/products";
import { getStockSections } from "@/lib/data/sections";
import { getEntrySummaries, type EntrySummary } from "@/lib/data/stock";
import { formatDate, formatDateLong, formatDateTime, getBusinessDate } from "@/lib/dates";
import { parseDate, toQuery } from "@/lib/search-params";

export const metadata: Metadata = { title: "Admin dashboard" };

export default function AdminDashboardPage({ searchParams }: PageProps<"/admin">) {
  return (
    <>
      <PageHeader title="Dashboard" />
      <Suspense fallback={null}>
        <MyCashBanner />
      </Suspense>
      <Suspense fallback={<CardsSkeleton />}>
        <Dashboard searchParams={searchParams} />
      </Suspense>
    </>
  );
}

/** A duty officer's own cash for the day: one tap to declare it (Admin → My Cash). Nothing for the admin. */
async function MyCashBanner() {
  const session = await requireAdmin();
  if (session.role !== "DUTY_OFFICER") return null;
  const { day, status, waiting, lockedNotice } = await getCashHome(session.userId);
  const action = waiting !== null || lockedNotice !== null;
  const text = action
    ? waiting === "EDIT_PENDING"
      ? "A correction to your cash needs your OK"
      : waiting === "LOCK_PENDING"
        ? "Your final cash figures need your OK"
        : "Your cash was locked: see the result"
    : status
      ? `Declared for ${formatDate(day.businessDate)}`
      : day.state === "OPEN"
        ? `Declare your cash for ${formatDate(day.businessDate)}`
        : day.state === "NOT_IN_VISTA"
          ? "No cash to declare today"
          : `Cash for ${formatDate(day.businessDate)}`;
  return (
    <Link
      href="/admin/my-cash"
      className={`flex items-center justify-between gap-3 rounded-2xl border p-4 transition-colors hover:bg-muted/40 ${action ? "border-warning/50 bg-warning/10" : "bg-card"}`}
      data-testid="my-cash-banner"
    >
      <span className="flex min-w-0 items-center gap-3">
        <Banknote className="size-5 shrink-0 text-primary" aria-hidden />
        <span className="min-w-0">
          <span className="block text-sm font-medium">My cash</span>
          <span className="block text-sm text-muted-foreground">{text}</span>
        </span>
      </span>
      <span className="flex shrink-0 items-center gap-2">
        {status && <CashStatusBadge status={status} />}
        <ArrowRight className="size-4 text-muted-foreground" aria-hidden />
      </span>
    </Link>
  );
}

async function Dashboard({ searchParams }: Pick<PageProps<"/admin">, "searchParams">) {
  await requireAdmin();
  const today = getBusinessDate();
  const date = parseDate((await searchParams).date, today);
  const [sections, summaries, counts] = await Promise.all([
    getStockSections(),
    getEntrySummaries(date, date),
    getCountableCounts(),
  ]);
  const entryOf = (sectionId: string, shift: CountShift) =>
    summaries.find((s) => s.sectionId === sectionId && s.shift === shift);
  const closed = summaries.filter((s) => s.closedAt).length;
  // Keeps today's page current while morning closings are still coming in.
  const morningPending =
    date === today &&
    sections.some((s) => s.isActive && (counts.get(s.id) ?? 0) > 0 && !["COMPLETED", "CLOSED"].includes(dayStatus(entryOf(s.id, "MORNING"))));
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
          {closed} of {sections.length * COUNT_SHIFTS.length} shift counts closed
          {awaitingClose > 0 && <span className="text-primary"> · {awaitingClose} waiting for you to close</span>}
        </p>
      </div>

      {morningPending && <AutoRefresh seconds={15} />}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {sections.map((section) => (
          <SectionCard
            key={section.id}
            name={section.name}
            slug={section.slug}
            isActive={section.isActive}
            date={date}
            entries={{ MORNING: entryOf(section.id, "MORNING"), EVENING: entryOf(section.id, "EVENING") }}
            productCount={counts.get(section.id) ?? 0}
          />
        ))}
      </div>

      <Link
        href={`/admin/closing${toQuery({ date })}`}
        className="flex items-center justify-between gap-3 rounded-2xl border border-primary/30 bg-primary/5 p-4 hover:bg-primary/10"
      >
        <span className="flex items-center gap-3">
          <FileSpreadsheet className="size-5 text-primary" />
          <span className="font-medium">Stock Closing Sheets</span>
        </span>
        <ArrowRight className="size-4 shrink-0 text-primary" />
      </Link>
    </>
  );
}

function SectionCard({
  name,
  slug,
  isActive,
  date,
  entries,
  productCount,
}: {
  name: string;
  slug: string;
  isActive: boolean;
  date: string;
  entries: Record<CountShift, EntrySummary | undefined>;
  productCount: number;
}) {
  return (
    <article className="flex flex-col rounded-2xl border bg-card p-4">
      <div>
        <h3 className="text-base font-semibold">{name}</h3>
        <p className="text-xs text-muted-foreground">
          {productCount} active product{productCount === 1 ? "" : "s"}
          {!isActive && " · section inactive"}
        </p>
      </div>

      <div className="mt-4 space-y-4">
        {COUNT_SHIFTS.map((shift) => {
          const summary = entries[shift];
          const status = dayStatus(summary);
          const closingDone = status === "COMPLETED" || status === "CLOSED";
          // Once opened, the count covers the products snapshotted at opening time.
          const total = summary ? summary.itemCount : productCount;
          return (
            <div key={shift} className="space-y-2" data-testid={`dash-${slug}-${shift.toLowerCase()}`}>
              <div className="flex items-center justify-between gap-2">
                <Step
                  label={`${SHIFT_LABEL[shift]} closing`}
                  counted={closingDone ? summary!.closedCount : 0}
                  total={total}
                  done={closingDone}
                  by={closingDone ? summary?.closingStaffName : null}
                  at={closingDone ? summary?.closingSubmittedAt : null}
                  status={<StatusBadge status={status} />}
                />
              </div>
              <div className="flex gap-2">
                {status === "COMPLETED" && (
                  <CloseEntryButton entryId={summary!.id} sectionName={`${name} (${SHIFT_LABEL[shift].toLowerCase()})`} className="flex-1" />
                )}
                {summary && (
                  <Link
                    href={`/admin/closing/counts/${summary.id}`}
                    className={buttonVariants({ variant: "outline", size: "sm", className: "flex-1" })}
                  >
                    View count <ArrowRight />
                  </Link>
                )}
              </div>
            </div>
          );
        })}
      </div>
      <div className="mt-auto" />
      {!entries.MORNING && !entries.EVENING && (
        <Link
          href={`/admin/closing${toQuery({ date, sheet: "counts" })}`}
          className={buttonVariants({ variant: "ghost", size: "sm", className: "mt-3 w-full" })}
        >
          View counts <ArrowRight />
        </Link>
      )}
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
  done = false,
  status,
}: {
  label: string;
  counted: number;
  total: number;
  by?: string | null;
  at?: Date | null;
  /** What to say when nothing is submitted. */
  missing?: string;
  /** Submitted: products left blank were simply not counted (the section does not stock them). */
  done?: boolean;
  status?: React.ReactNode;
}) {
  const pct = total ? Math.round((counted / total) * 100) : 0;
  return (
    <div className="w-full space-y-1.5">
      <div className="flex items-center justify-between gap-2 text-sm">
        <span className="font-medium">{label}</span>
        <span className="flex items-center gap-2 tabular-nums text-muted-foreground">
          {counted}/{total} {status}
        </span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-muted">
        <div className={pct === 100 || done ? "h-full bg-success" : "h-full bg-primary"} style={{ width: `${done ? 100 : pct}%` }} />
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
      <CardGridSkeleton />
    </div>
  );
}
