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
import { getCashDay, getMyCash, type StaffCashDay } from "@/lib/data/cash";
import { formatDate, formatDateLong, formatDateTime, formatTime, getBusinessDate } from "@/lib/dates";
import { closeRule, formatClock, shiftHours } from "@/lib/shifts";
import { CashForm } from "./cash-form";
import { EditRequest, LockedNotice, LockRequest } from "./requests";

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
  const [days, window] = await Promise.all([getMyCash(session.userId), getCashDay(session.userId)]);
  const date = window.businessDate;
  const current = days.find((d) => d.businessDate === date) ?? null;
  // A request from the admin about another day (e.g. yesterday's, reconciled this morning) is answered here too.
  const otherRequests = days.filter((d) => d.businessDate !== date && d.pending && (d.status === "EDIT_PENDING" || d.status === "LOCK_PENDING"));
  // Days the admin locked without asking, until the staff member presses OK on the notice.
  const unseen = (d: StaffCashDay) => d.status === "LOCKED" && d.notice !== null && d.notice.seenAt === null;
  const otherNotices = days.filter((d) => d.businessDate !== date && unseen(d));
  const history = days.filter((d) => d.businessDate !== date && !otherRequests.includes(d) && !otherNotices.includes(d));
  const waiting = (current !== null && current.status !== "LOCKED") || otherRequests.length > 0;
  const shift = window.shift;
  const isToday = date === today;

  return (
    <>
      {/* Pick up the admin's requests, and the window opening or being reopened, without a reload. */}
      {(waiting || (!current && window.state !== "WEEK_OFF")) && <AutoRefresh seconds={waiting ? 15 : 30} />}
      <section>
        <p className="text-xs font-medium tracking-widest text-primary uppercase">Cash & card · {formatDateLong(date)}</p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight">{isToday ? "Today's cash" : `Cash for ${formatDate(date)}`}</h1>
        {shift && (
          <p className="text-sm text-muted-foreground" data-testid="cash-shift">
            {shift.name} shift · {shiftHours(shift)}
            {!current && window.state === "OPEN" && (
              <>
                {" "}
                · declare by <span className="font-medium text-foreground">{formatTime(window.closesAt)}</span>
              </>
            )}
          </p>
        )}
        {!current && window.state === "OPEN" && (
          <p className="text-sm text-muted-foreground">At the end of your shift, count your notes and coins and enter your card total.</p>
        )}
      </section>

      {otherRequests.map((d) => (
        <div key={d.id} className="space-y-2">
          <p className="text-sm font-medium">For {formatDateLong(d.businessDate)}</p>
          {d.status === "EDIT_PENDING" ? <EditRequest request={d.pending!} /> : <LockRequest request={d.pending!} />}
        </div>
      ))}

      {otherNotices.map((d) => (
        <LockedNotice key={d.id} day={d} today={d.businessDate === today} />
      ))}

      {current ? (
        unseen(current) ? (
          <LockedNotice day={current} today={isToday} />
        ) : current.status === "EDIT_PENDING" && current.pending ? (
          <EditRequest request={current.pending} />
        ) : current.status === "LOCK_PENDING" && current.pending ? (
          <LockRequest request={current.pending} />
        ) : (
          <DayCard day={current} today={isToday} />
        )
      ) : window.state === "WEEK_OFF" ? (
        <Notice icon={CalendarOff} testId="cash-week-off" title="You are on week off today.">
          Staff on week off do not declare cash and card. If you worked today, ask the admin to set your shift on the Daily Roster.
        </Notice>
      ) : window.state === "NOT_YET" ? (
        <Notice icon={Clock} testId="cash-not-yet" title={`Opens when your shift starts, at ${formatClock(shift!.startMinute)}.`}>
          Declare your cash and card at the end of your {shift!.name} shift. This page opens the form by itself.
        </Notice>
      ) : window.state === "CLOSED" ? (
        <Notice icon={Lock} testId="cash-closed" title={`Cash declaration closed at ${formatTime(window.closesAt)}.`}>
          {shift ? `Your ${shift.name} shift's declaration closes ${closeRule(shift.cashCloseMinutes, "at the end of the business day")}. ` : ""}
          If you have not declared, ask the admin to reopen it.
        </Notice>
      ) : (
        <>
          {window.reopenedUntil && (
            <p className="rounded-xl border border-warning/40 bg-warning/10 px-3 py-2 text-sm" data-testid="cash-reopened">
              The admin reopened your declaration until <b>{formatTime(window.reopenedUntil)}</b>.
            </p>
          )}
          <CashForm userId={session.userId} businessDate={date} />
        </>
      )}

      <section className="space-y-2" data-testid="cash-history">
        <h2 className="text-sm font-medium text-muted-foreground">History</h2>
        {history.length === 0 ? (
          <p className="rounded-2xl border border-dashed p-5 text-center text-sm text-muted-foreground">No earlier days yet.</p>
        ) : (
          <ul className="space-y-2">
            {history.map((d) => (
              <li key={d.id}>
                <DayCard day={d} today={d.businessDate === today} />
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}

function Notice({ icon: Icon, title, testId, children }: { icon: typeof Clock; title: string; testId: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start gap-3 rounded-2xl border border-dashed p-5" data-testid={testId}>
      <Icon className="mt-0.5 size-6 shrink-0 text-muted-foreground" />
      <div>
        <p className="font-medium">{title}</p>
        <p className="text-sm text-muted-foreground">{children}</p>
      </div>
    </div>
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
      {/* Three across; an amount too wide for its third moves to the next line instead of overflowing. */}
      <dl className="mt-2 flex flex-wrap gap-x-4 gap-y-2 text-sm tabular-nums [&>div]:min-w-fit [&>div]:flex-1">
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
