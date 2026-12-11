import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { CalendarOff, ChevronLeft, Clock, Lock } from "lucide-react";
import { AutoRefresh } from "@/components/auto-refresh";
import { Brand } from "@/components/brand";
import { Breakdown, CashStatusBadge, ResultTable } from "@/components/cash";
import { LogoutButton } from "@/components/logout-button";
import { Skeleton } from "@/components/ui/skeleton";
import { requireStaff } from "@/lib/auth/dal";
import { formatRupees } from "@/lib/cash";
import { getRoster } from "@/lib/data/allocation";
import { getMyCash, type StaffCashDay } from "@/lib/data/cash";
import { formatDate, formatDateLong, formatDateTime, getBusinessDate } from "@/lib/dates";
import { WEEK_OFF } from "@/lib/shifts";
import { CashForm } from "./cash-form";
import { EditRequest, LockRequest } from "./requests";

export const metadata: Metadata = { title: "Cash & card" };

export default function StaffCashPage() {
  return (
    <div className="flex flex-1 flex-col">
      <header className="sticky top-0 z-30 border-b bg-card/90 backdrop-blur supports-backdrop-filter:bg-card/80">
        <div className="mx-auto flex h-16 max-w-3xl items-center justify-between gap-3 px-4">
          <div className="flex min-w-0 items-center gap-1">
            <Link
              href="/staff"
              className="-ml-2 flex size-10 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground"
              aria-label="Back to my duties"
            >
              <ChevronLeft className="size-5" />
            </Link>
            <Brand />
          </div>
          <LogoutButton iconOnly />
        </div>
      </header>
      <main className="mx-auto w-full max-w-3xl flex-1 space-y-5 px-4 py-5 pb-36">
        <Suspense fallback={<CashSkeleton />}>
          <StaffCash />
        </Suspense>
      </main>
    </div>
  );
}

async function StaffCash() {
  const session = await requireStaff();
  const today = getBusinessDate();
  const [days, roster] = await Promise.all([getMyCash(session.userId), getRoster(today)]);
  const todays = days.find((d) => d.businessDate === today) ?? null;
  const history = days.filter((d) => d.businessDate !== today);
  const waiting = todays !== null && todays.status !== "LOCKED";
  const weekOff = roster[session.userId] === WEEK_OFF;

  return (
    <>
      {/* Pick up the admin's requests without a reload. */}
      {waiting && <AutoRefresh seconds={15} />}
      <section>
        <p className="text-xs font-medium tracking-widest text-primary uppercase">Cash & card · {formatDateLong(today)}</p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight">Today&apos;s cash</h1>
        {!todays && !weekOff && (
          <p className="text-sm text-muted-foreground">At the end of your shift, count your notes and coins and enter your card total.</p>
        )}
      </section>

      {!todays && weekOff ? (
        <div className="flex items-start gap-3 rounded-2xl border border-dashed p-5" data-testid="cash-week-off">
          <CalendarOff className="mt-0.5 size-6 shrink-0 text-muted-foreground" />
          <div>
            <p className="font-medium">You are on week off today.</p>
            <p className="text-sm text-muted-foreground">
              Staff on week off do not declare cash and card. If you worked today, ask the admin to set your shift on the Daily Roster.
            </p>
          </div>
        </div>
      ) : !todays ? (
        <CashForm userId={session.userId} businessDate={today} />
      ) : todays.status === "EDIT_PENDING" && todays.pending ? (
        <EditRequest request={todays.pending} />
      ) : todays.status === "LOCK_PENDING" && todays.pending ? (
        <LockRequest request={todays.pending} />
      ) : (
        <DayCard day={todays} today />
      )}

      <section className="space-y-2" data-testid="cash-history">
        <h2 className="text-sm font-medium text-muted-foreground">History</h2>
        {history.length === 0 ? (
          <p className="rounded-2xl border border-dashed p-5 text-center text-sm text-muted-foreground">No earlier days yet.</p>
        ) : (
          <ul className="space-y-2">
            {history.map((d) => (
              <li key={d.id}>
                <DayCard day={d} />
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}

/** One day: declared cash and card, status, and once locked the Vista figures and the result (read-only). */
function DayCard({ day, today = false }: { day: StaffCashDay; today?: boolean }) {
  const locked = day.status === "LOCKED" && day.locked;
  return (
    <article className="rounded-2xl border bg-card p-4" data-testid={`cash-day-${day.businessDate}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 font-semibold">
          {locked && <Lock className="size-4 text-success" aria-label="Locked" />}
          {today ? "Today" : formatDate(day.businessDate)}
        </p>
        <CashStatusBadge status={day.status} />
      </div>
      <dl className="mt-2 grid grid-cols-3 gap-2 text-sm tabular-nums">
        <div>
          <dt className="text-xs text-muted-foreground">Cash</dt>
          <dd className="font-medium">{formatRupees(day.cash)}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Card</dt>
          <dd className="font-medium">{formatRupees(day.card)}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Total</dt>
          <dd className="font-medium">{formatRupees(day.cash + day.card)}</dd>
        </div>
      </dl>
      {locked && day.locked && day.locked.expectedCash !== null && day.locked.expectedCard !== null ? (
        <ResultTable
          className="mt-3"
          cash={day.cash}
          card={day.card}
          vistaCash={day.locked.expectedCash}
          vistaCard={day.locked.expectedCard}
          testId={`cash-result-${day.businessDate}`}
        />
      ) : (
        <p className="mt-2 flex items-center gap-1.5 text-xs text-muted-foreground">
          <Clock className="size-3.5" />
          Submitted {formatDateTime(day.submittedAt)}
          {day.status === "SUBMITTED" ? " · waiting for the admin" : day.status !== "LOCKED" ? " · waiting for you" : ""}
        </p>
      )}
      <details className="mt-2 text-sm">
        <summary className="cursor-pointer text-xs text-muted-foreground">Notes and coins</summary>
        <Breakdown className="mt-2" counts={day.counts} card={day.card} />
      </details>
    </article>
  );
}

function CashSkeleton() {
  return (
    <div className="space-y-4">
      <Skeleton className="h-16 w-full rounded-2xl" />
      <Skeleton className="h-80 w-full rounded-2xl" />
      <Skeleton className="h-24 w-full rounded-2xl" />
    </div>
  );
}
