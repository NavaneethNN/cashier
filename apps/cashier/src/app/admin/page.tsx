import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ArrowRight, Download, FileSpreadsheet, Hourglass, UserX } from "lucide-react";
import { AutoRefresh } from "@/components/auto-refresh";
import { DateInput, FilterForm } from "@/components/filters";
import { PageHeader } from "@/components/page-header";
import { CloseDayButton, CloseEntryButton } from "@/components/close-stock-buttons";
import { StatusBadge } from "@/components/status-badge";
import { buttonVariants } from "@kg/ui/button";
import { Skeleton } from "@kg/ui/skeleton";
import { CardGridSkeleton } from "@/components/skeletons";
import { MyCashBanner } from "@/components/my-cash-banner";
import { QrOfficeNotice } from "@/components/qr/office-notice";
import { requireOffice } from "@/lib/auth/dal";
import { can, canLockStock, menuAreas } from "@/lib/permissions";
import { getQrSetting } from "@kg/qr/qr-setting";
import { dayStatus } from "@/lib/constants";
import { COUNT_SHIFTS, type CountShift, SHIFT_LABEL } from "@/lib/count-shift";
import { getCountableCounts } from "@/lib/data/products";
import { getSectionPeople } from "@/lib/data/roster";
import { getRosterShifts, getWorkShifts } from "@/lib/data/shifts";
import { getEveningGate } from "@/lib/data/evening-gate";
import { lateMorningClosings, lateMorningText } from "@/lib/evening-gate";
import { shiftTimes } from "@/lib/shifts";
import { formatTime } from "@kg/core/dates";
import { noEveningCloserText, sectionsWithoutEveningCloser } from "@/lib/evening-roster";
import { getStockSections } from "@/lib/data/sections";
import { getEntrySummaries, type EntrySummary } from "@/lib/data/stock";
import { type CountEdit, timeBeside } from "@/lib/closing-edits";
import { formatDateLong, formatDateTime, getBusinessDate } from "@kg/core/dates";
import { parseDate, toQuery } from "@/lib/search-params";

export const metadata: Metadata = { title: "Admin dashboard" };

export default function AdminDashboardPage({ searchParams }: PageProps<"/admin">) {
  return (
    <>
      <PageHeader title="Dashboard" />
      <Suspense fallback={null}>
        <OwnCash />
      </Suspense>
      <Suspense fallback={<CardsSkeleton />}>
        <Dashboard searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function OwnCash() {
  const session = await requireOffice();
  return (
    <>
      <MyCashBanner session={session} />
      <QrOfficeNotice session={session} />
    </>
  );
}

/** What the person's role opens: the day's stock counts (with Stock Closing), and a link to each area. */
async function Dashboard({ searchParams }: Pick<PageProps<"/admin">, "searchParams">) {
  const { access } = await requireOffice();
  if (!can(access, "closing"))
    return <AreaLinks areas={menuAreas(access, (await getQrSetting()).enabled).map(({ key, label, href, hint }) => ({ key, label, href, hint }))} />;
  const canLock = canLockStock(access);
  const today = getBusinessDate();
  const date = parseDate((await searchParams).date, today);
  const [sections, summaries, counts] = await Promise.all([getStockSections(), getEntrySummaries(date, date), getCountableCounts()]);
  const entryOf = (sectionId: string, shift: CountShift) => summaries.find((s) => s.sectionId === sectionId && s.shift === shift);
  const closed = summaries.filter((s) => s.closedAt).length;
  // Keeps today's page current while morning closings are still coming in.
  const morningPending =
    date === today && sections.some((s) => s.isActive && (counts.get(s.id) ?? 0) > 0 && !["COMPLETED", "CLOSED"].includes(dayStatus(entryOf(s.id, "MORNING"))));
  const awaitingClose = summaries.filter((s) => dayStatus(s) === "COMPLETED").length;
  // Today only: a section whose team has nobody who may do the Evening closing (29 Dec 2026: no
  // Evening staff on the roster, so a closer signing in would have found nothing to count).
  const noCloser = date === today ? await eveningCloserGaps(today, sections, counts, summaries) : [];
  // Today only: a Morning closing still missing after the Morning shift ended keeps every Evening count locked.
  const late = date === today ? await lateMorning(today) : null;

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
          {canLock && awaitingClose > 0 && <CloseDayButton date={date} count={awaitingClose} />}
          <a
            href={`/api/admin/export${toQuery({ from: date, to: date })}`}
            className={buttonVariants({ size: "lg", variant: canLock && awaitingClose > 0 ? "outline" : "default" })}
          >
            <Download /> Download Excel
          </a>
        </div>
      </div>

      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lg font-semibold">{formatDateLong(date)}</h2>
        <p className="text-sm text-muted-foreground">
          {closed} of {sections.length * COUNT_SHIFTS.length} shift counts closed
          {awaitingClose > 0 && (
            <span className="text-primary">
              {" "}
              · {awaitingClose} waiting {canLock ? "for you to close" : "to be closed"}
            </span>
          )}
        </p>
      </div>

      {morningPending && <AutoRefresh seconds={15} />}

      {late && late.pending.length > 0 && (
        <div className="flex items-start gap-3 rounded-2xl border border-warning/40 bg-warning/10 p-4" data-testid="late-morning" role="status">
          <Hourglass className="mt-0.5 size-5 shrink-0 text-warning" aria-hidden />
          <div className="min-w-0 space-y-1">
            <p className="font-medium">{lateMorningText(late.pending)}</p>
            <p className="text-sm text-muted-foreground">
              The Morning shift ended at {formatTime(late.due)}. Ask {late.pending.length === 1 ? "that section" : "those sections"} to submit, or open the
              evening closing early in Settings.
            </p>
            {can(access, "settings") && (
              <Link href="/admin/settings" className={buttonVariants({ variant: "outline", size: "sm", className: "mt-1" })}>
                Open Settings <ArrowRight />
              </Link>
            )}
          </div>
        </div>
      )}

      {noCloser.length > 0 && (
        <div className="flex items-start gap-3 rounded-2xl border border-warning/40 bg-warning/10 p-4" data-testid="no-evening-closer" role="status">
          <UserX className="mt-0.5 size-5 shrink-0 text-warning" aria-hidden />
          <div className="min-w-0 space-y-1">
            <p className="font-medium">{noEveningCloserText(noCloser)}</p>
            <p className="text-sm text-muted-foreground">
              Closers can count only the sections they are on today&apos;s roster for. Put them on the Duty Roster with an Evening shift and their section
              before they close.
            </p>
            {can(access, "roster") && (
              <Link href="/admin/roster" className={buttonVariants({ variant: "outline", size: "sm", className: "mt-1" })}>
                Open Duty Roster <ArrowRight />
              </Link>
            )}
          </div>
        </div>
      )}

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
            canLock={canLock}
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

/** Today's late Morning closings: those the Evening closing still waits for once the Morning shift has ended. */
async function lateMorning(today: string) {
  const [gate, shifts] = await Promise.all([getEveningGate(today), getWorkShifts()]);
  const ends = shifts.filter((s) => s.isActive && s.worksAs === "MORNING").map((s) => shiftTimes(s, today).end.getTime());
  if (ends.length === 0) return null;
  const due = new Date(Math.max(...ends));
  return { due, pending: lateMorningClosings(gate, due) };
}

/** Today's sections that close stock but have nobody on the roster who may do their Evening closing. */
async function eveningCloserGaps(
  today: string,
  sections: { id: string; name: string; isActive: boolean }[],
  counts: Map<string, number>,
  summaries: EntrySummary[],
) {
  const [people, shifts] = await Promise.all([getSectionPeople(today), getRosterShifts(today)]);
  const required = sections.filter((s) => s.isActive && (counts.get(s.id) ?? 0) > 0);
  const done = new Set(summaries.filter((s) => s.shift === "EVENING" && ["COMPLETED", "CLOSED"].includes(dayStatus(s))).map((s) => s.sectionId));
  return sectionsWithoutEveningCloser(required, people, (userId) => shifts[userId]?.worksAs, done);
}

/** The dashboard of a role without Stock Closing: a card for each area it opens. */
function AreaLinks({ areas }: { areas: { key: string; label: string; href: string; hint: string }[] }) {
  return (
    <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3" data-testid="area-links">
      {areas.map((a) => (
        <li key={a.key}>
          <Link href={a.href} className="flex h-full items-center justify-between gap-3 rounded-2xl border bg-card p-4 transition-colors hover:bg-muted/40">
            <span className="min-w-0">
              <span className="block font-medium">{a.label}</span>
              <span className="block text-sm text-muted-foreground">{a.hint}</span>
            </span>
            <ArrowRight className="size-4 shrink-0 text-muted-foreground" />
          </Link>
        </li>
      ))}
    </ul>
  );
}

function SectionCard({
  name,
  slug,
  isActive,
  date,
  entries,
  productCount,
  canLock,
}: {
  name: string;
  slug: string;
  isActive: boolean;
  date: string;
  entries: Record<CountShift, EntrySummary | undefined>;
  productCount: number;
  canLock: boolean;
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
                  edit={closingDone ? summary?.lastEdit : null}
                  status={<StatusBadge status={status} />}
                />
              </div>
              <div className="flex gap-2">
                {canLock && status === "COMPLETED" && (
                  <CloseEntryButton entryId={summary!.id} sectionName={`${name} (${SHIFT_LABEL[shift].toLowerCase()})`} className="flex-1" />
                )}
                {summary && (
                  <Link href={`/admin/closing/counts/${summary.id}`} className={buttonVariants({ variant: "outline", size: "sm", className: "flex-1" })}>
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
  edit,
  missing = "Not submitted",
  done = false,
  status,
}: {
  label: string;
  counted: number;
  total: number;
  by?: string | null;
  at?: Date | null;
  /** The latest change after submitting: shown first, with the submission under it. */
  edit?: CountEdit | null;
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
      {by && edit ? (
        <div className="space-y-0.5 text-xs text-muted-foreground" data-testid="closing-edited">
          <p className="truncate">
            Edited by <span className="text-foreground">{edit.by ?? "someone"}</span> · <span className="text-foreground">{formatDateTime(edit.at)}</span>
          </p>
          <p className="truncate">
            Submitted by {by} · {timeBeside(at, edit.at)}
          </p>
        </div>
      ) : (
        <p className="truncate text-xs text-muted-foreground">
          {by ? (
            <>
              <span className="text-foreground">{by}</span> · {formatDateTime(at)}
            </>
          ) : (
            missing
          )}
        </p>
      )}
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
