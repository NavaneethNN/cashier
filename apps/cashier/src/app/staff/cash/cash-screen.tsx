import Link from "next/link";
import { CalendarOff, CheckCircle2, ChevronRight, Clock, Lock } from "lucide-react";
import { AutoRefresh } from "@/components/auto-refresh";
import { Breakdown, CashStatusBadge, OutcomeBadge, ResultTable } from "@/components/cash";
import { buttonVariants } from "@kg/ui/button";
import { Skeleton } from "@kg/ui/skeleton";
import type { Session } from "@/lib/auth/dal";
import { formatRupees } from "@kg/core/cash";
import { type HistorySummary, monthName, monthStart, summarizeHistory } from "@/lib/cash-history";
import { canGiveChange, HANDOVER_LABEL } from "@/lib/change-cash";
import { getCashDay, getCashHistory, getMyCash, getVoucherPhotoSetting, type StaffCashDay } from "@/lib/data/cash";
import { getChangeCashSetting, getChangeReceivers, getMyHandovers, type HandoverView } from "@/lib/data/change-cash";
import { isTestMode } from "@kg/core/test-mode";
import { formatDate, formatDateLong, formatDateTime, formatTime, getBusinessDate } from "@kg/core/dates";
import { nothingToDeclare } from "@/lib/cash-window";
import { formatClock, shiftHours } from "@/lib/shifts";
import { CashForm } from "./cash-form";
import { type ChangeCashItem, ChangeCashInbox } from "./change-cash";
import { EditRequest, LockedNotice, LockRequest } from "./requests";
import { MyVouchers } from "./vouchers";

/**
 * One person's own cash & card: today's declaration (or why there is none), the
 * admin's requests, change cash, this month's result and the latest days. Used by
 * staff (/staff/cash) and by people not on the roster (My Cash), who declare the same
 * way but have no roster shift (open all business day) and no change cash.
 */
export async function CashScreen({ session, historyHref }: { session: Session; historyHref: string }) {
  const today = getBusinessDate();
  const [days, window, handovers, test, month, changeCash, voucherPhoto] = await Promise.all([
    getMyCash(session.userId),
    getCashDay(session),
    getMyHandovers(session.userId),
    isTestMode(),
    getCashHistory({ from: monthStart(today), to: today, userId: session.userId }),
    getChangeCashSetting(),
    getVoucherPhotoSetting(),
  ]);
  const date = window.businessDate;
  const current = days.find((d) => d.businessDate === date) ?? null;
  const declaredOn = (iso: string) => days.find((d) => d.businessDate === iso) ?? null;
  // Change cash: the form offers it to Morning / Mid shifts (any staff member in test mode) who have not declared yet.
  // Someone not on the roster never hands it over, and nobody does while change cash is off (Settings).
  const giving =
    changeCash.enabled &&
    session.access.onRoster &&
    session.access.declaresCash &&
    !current &&
    window.state === "OPEN" &&
    (test || canGiveChange(window.shift?.worksAs));
  const changeItems = await changeCashItems(session.userId, handovers, declaredOn, changeCash.enabled);
  const holding = handovers.received
    .filter((h) => h.businessDate === date && (h.status === "PENDING" || h.status === "ACCEPTED"))
    .map((h) => ({ amount: h.amount, from: h.from.fullName }));
  const receivers = giving ? await getChangeReceivers(session.userId, date) : undefined;
  // A request from the admin about another day (e.g. yesterday's, reconciled this morning) is answered here too.
  const otherRequests = days.filter((d) => d.businessDate !== date && d.pending && (d.status === "EDIT_PENDING" || d.status === "LOCK_PENDING"));
  // Days the admin locked without asking, until the staff member presses OK on the notice.
  const unseen = (d: StaffCashDay) => d.status === "LOCKED" && d.notice !== null && d.notice.seenAt === null;
  const otherNotices = days.filter((d) => d.businessDate !== date && unseen(d));
  const history = days.filter((d) => d.businessDate !== date && !otherRequests.includes(d) && !otherNotices.includes(d));
  const waiting = (current !== null && current.status !== "LOCKED") || otherRequests.length > 0 || changeItems.some((i) => i.kind !== "closed");
  const shift = window.shift;
  const isToday = date === today;

  return (
    <>
      {/* Pick up the admin's requests, and the window opening or being reopened, without a reload. */}
      {(waiting || (!current && window.state !== "WEEK_OFF" && !nothingToDeclare(window.state))) && <AutoRefresh seconds={waiting ? 15 : 30} />}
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
          <p className="text-sm text-muted-foreground">At the end of your {shift ? "shift" : "duty"}, count your notes and coins and enter your card total.</p>
        )}
      </section>

      <ChangeCashInbox items={changeItems} today={today} />

      {otherRequests.map((d) => (
        <div key={d.id} className="space-y-2">
          <p className="text-sm font-medium">For {formatDateLong(d.businessDate)}</p>
          {d.status === "EDIT_PENDING" ? <EditRequest request={d.pending!} change={d.change} voucher={d.voucher} /> : <LockRequest request={d.pending!} />}
        </div>
      ))}

      {otherNotices.map((d) => (
        <LockedNotice key={d.id} day={d} today={d.businessDate === today} />
      ))}

      {current ? (
        unseen(current) ? (
          <LockedNotice day={current} today={isToday} />
        ) : current.status === "EDIT_PENDING" && current.pending ? (
          <EditRequest request={current.pending} change={current.change} voucher={current.voucher} />
        ) : current.status === "LOCK_PENDING" && current.pending ? (
          <LockRequest request={current.pending} />
        ) : (
          <DayCard day={current} today={isToday} handovers={handovers} />
        )
      ) : window.state === "NOT_IN_ROLE" ? (
        <Notice icon={CheckCircle2} testId="cash-not-in-role" title="No declaration needed">
          Your role does not declare cash. If you did bill, tell the admin: once Vista shows it, you can declare here.
        </Notice>
      ) : window.state === "NOT_IN_VISTA" ? (
        <Notice icon={CheckCircle2} testId="cash-not-in-vista" title="No declaration needed">
          You did not take any cash or card in Vista on {formatDate(date)}, so there is nothing to declare. If you did bill, tell the admin.
        </Notice>
      ) : window.state === "NO_CASH_SECTION" ? (
        <Notice icon={CheckCircle2} testId="cash-no-cash-section" title="No declaration needed">
          The section you are in on {formatDate(date)} does not take cash. If you did bill, tell the admin: once Vista shows it, you can declare here.
        </Notice>
      ) : window.state === "WEEK_OFF" ? (
        <Notice icon={CalendarOff} testId="cash-week-off" title="Week off" />
      ) : window.state === "NOT_YET" ? (
        <Notice icon={Clock} testId="cash-not-yet" title={`Opens at ${formatClock(shift!.startMinute)}`} />
      ) : window.state === "CLOSED" ? (
        <Notice icon={Lock} testId="cash-closed" title={`Closed at ${formatTime(window.closesAt)}`} />
      ) : (
        <>
          {window.reopenedUntil && (
            <p className="rounded-xl border border-warning/40 bg-warning/10 px-3 py-2 text-sm" data-testid="cash-reopened">
              Reopened until <b>{formatTime(window.reopenedUntil)}</b>
            </p>
          )}
          <CashForm userId={session.userId} businessDate={date} receivers={receivers} holding={holding} voucherPhoto={voucherPhoto.enabled} />
        </>
      )}

      <MonthStrip summary={summarizeHistory(month.days)} today={today} historyHref={historyHref} />

      <section className="space-y-2" data-testid="cash-history">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-medium text-muted-foreground">Latest days</h2>
          <Link href={historyHref} className="text-sm font-medium text-primary hover:underline" data-testid="cash-history-link">
            Full history
          </Link>
        </div>
        {history.length === 0 ? (
          <p className="rounded-2xl border border-dashed p-5 text-center text-sm text-muted-foreground">No earlier days yet.</p>
        ) : (
          <ul className="space-y-2">
            {history.slice(0, RECENT_DAYS).map((d) => (
              <li key={d.id}>
                <DayCard day={d} today={d.businessDate === today} handovers={handovers} />
              </li>
            ))}
          </ul>
        )}
        {history.length > RECENT_DAYS && (
          <Link href={historyHref} className={buttonVariants({ variant: "outline", size: "lg", className: "w-full" })}>
            See all {history.length} earlier days, by day, month or dates
          </Link>
        )}
      </section>
    </>
  );
}

function Notice({ icon: Icon, title, testId, children }: { icon: typeof Clock; title: string; testId: string; children?: React.ReactNode }) {
  return (
    <div className="flex items-start gap-3 rounded-2xl border border-dashed p-5" data-testid={testId}>
      <Icon className="mt-0.5 size-6 shrink-0 text-muted-foreground" />
      <div>
        <p className="font-medium">{title}</p>
        {children && <p className="text-sm text-muted-foreground">{children}</p>}
      </div>
    </div>
  );
}

/**
 * What this person has to do about change cash, on any day: answer one sent to
 * them, return one they hold (Cash closed), see one waiting for the admin, deal
 * with a rejection of theirs, and see that theirs was closed.
 */
async function changeCashItems(
  userId: string,
  { given, received }: { given: HandoverView[]; received: HandoverView[] },
  declaredOn: (iso: string) => StaffCashDay | null,
  /** Change cash is on (Settings): a rejected one can be given to someone else; otherwise only put back. */
  changeCashOn: boolean,
): Promise<ChangeCashItem[]> {
  const items: ChangeCashItem[] = [];
  for (const h of received) {
    if (h.status === "PENDING") items.push({ kind: "answer", h });
    else if (h.status === "ACCEPTED") items.push({ kind: "return", h, declared: declaredOn(h.businessDate) !== null });
    else if (h.status === "RETURNED") items.push({ kind: "waiting", h });
  }
  // A rejection is open while the declaration still holds the change cash and nothing newer is under way for it.
  const seen = new Set<string>();
  // Receivers are looked up once per business date, whatever the number of rejections.
  const receiversOn = new Map<string, ReturnType<typeof getChangeReceivers>>();
  const receiversFor = (date: string) => {
    if (!receiversOn.has(date)) receiversOn.set(date, getChangeReceivers(userId, date));
    return receiversOn.get(date)!;
  };
  for (const h of given) {
    if (seen.has(h.declarationId)) continue;
    seen.add(h.declarationId); // newest first: only the latest handover of each declaration
    const d = declaredOn(h.businessDate);
    if (h.status === "REJECTED" && d && d.id === h.declarationId && d.change > 0) {
      items.push({
        kind: "rejected",
        h,
        receivers: changeCashOn ? await receiversFor(h.businessDate) : null,
        putBack: d.status === "SUBMITTED" ? { declarationId: d.id, version: d.version } : null,
      });
    }
  }
  for (const h of given) if (h.status === "CONFIRMED" && !h.giverSeenAt) items.push({ kind: "closed", h });
  return items;
}

/** Earlier days shown on the cash page; the rest are on the history page. */
const RECENT_DAYS = 5;

/** This month's closed (locked) cash so far: the overall shortage or excess, with a link to the full history. */
function MonthStrip({ summary: s, today, historyHref }: { summary: HistorySummary; today: string; historyHref: string }) {
  if (s.declared === 0) return null;
  return (
    <Link href={historyHref} className="block rounded-2xl border bg-card p-4 transition-colors hover:bg-muted/40" data-testid="cash-month">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-medium">This month so far</p>
        <span className="flex items-center gap-1 text-xs text-muted-foreground">
          {monthName(today)} <ChevronRight className="size-3.5" />
        </span>
      </div>
      <div className="mt-2 flex flex-wrap items-baseline gap-x-3 gap-y-1">
        {s.locked > 0 ? (
          <OutcomeBadge diff={s.net} className="text-lg font-semibold" />
        ) : (
          <span className="text-sm text-muted-foreground">No day locked yet</span>
        )}
        <span className="text-xs text-muted-foreground">
          {s.locked} locked {s.locked === 1 ? "day" : "days"}
          {s.shortDays > 0 && ` · short on ${s.shortDays}`}
          {s.excessDays > 0 && ` · excess on ${s.excessDays}`}
          {s.waiting > 0 && ` · ${s.waiting} waiting for the result`}
        </span>
      </div>
    </Link>
  );
}

/** One day: declared cash and card, status, and once locked the Vista figures and the result (read-only). */
function DayCard({ day, today = false, handovers }: { day: StaffCashDay; today?: boolean; handovers: { given: HandoverView[]; received: HandoverView[] } }) {
  const locked = day.status === "LOCKED" && day.locked;
  // The latest handover of this declaration's change cash, and change cash received that day.
  const gave = handovers.given.find((h) => h.declarationId === day.id) ?? null;
  const got = handovers.received.filter((h) => h.businessDate === day.businessDate && h.status !== "REJECTED");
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
      {gave && (day.change > 0 || gave.status === "REJECTED") && (
        <p className="mt-2 rounded-lg bg-muted px-3 py-1.5 text-xs" data-testid={`cash-change-given-${day.businessDate}`}>
          Change cash {formatRupees(gave.amount)} → <b>{gave.to.fullName}</b> ·{" "}
          {day.change === 0 && gave.status === "REJECTED" ? "rejected, put back in your cash" : HANDOVER_LABEL[gave.status].giver}
        </p>
      )}
      {got.map((h) => (
        <p key={h.id} className="mt-2 rounded-lg bg-muted px-3 py-1.5 text-xs" data-testid={`cash-change-received-${day.businessDate}`}>
          Change cash {formatRupees(h.amount)} from <b>{h.from.fullName}</b> · {HANDOVER_LABEL[h.status].receiver}
        </p>
      ))}
      {day.vouchers.length > 0 && <MyVouchers vouchers={day.vouchers} canResend={day.status === "SUBMITTED"} />}
      <details className="mt-2 text-sm">
        <summary className="cursor-pointer text-xs text-muted-foreground">Notes and coins</summary>
        <Breakdown className="mt-2" counts={day.counts} card={day.card} change={day.change} changeTo={gave?.to.fullName} voucher={day.voucher} />
      </details>
    </article>
  );
}

export function CashSkeleton() {
  return (
    <div className="space-y-4">
      <Skeleton className="h-16 w-full rounded-2xl" />
      <Skeleton className="h-80 w-full rounded-2xl" />
      <Skeleton className="h-24 w-full rounded-2xl" />
    </div>
  );
}
