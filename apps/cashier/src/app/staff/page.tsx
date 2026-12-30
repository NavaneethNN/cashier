import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { CalendarClock, ChevronRight, ClipboardCheck, Info, FlaskConical, PackagePlus, Ticket, Wallet } from "lucide-react";
import { AutoRefresh } from "@/components/auto-refresh";
import { CashStatusBadge } from "@/components/cash";
import { getCashHome, hasOwnCash } from "@/lib/data/cash";
import { getHandoverHome } from "@/lib/data/change-cash";
import { Brand } from "@/components/brand";
import { LogoutButton } from "@/components/logout-button";
import { StatusBadge } from "@/components/status-badge";
import { Skeleton } from "@kg/ui/skeleton";
import { getCountingSections, requireStaff } from "@/lib/auth/dal";
import { DAY_STATUS_LABEL, dayStatus } from "@/lib/constants";
import { allowedCountShifts, COUNT_SHIFTS, type CountShift } from "@/lib/count-shift";
import { EveningLocked } from "@/components/evening-locked";
import { getEveningGate } from "@/lib/data/evening-gate";
import { getNames } from "@/lib/data/allocation";
import { getTestMode } from "@kg/core/test-mode";
import { getMyShift, getRosterShifts } from "@/lib/data/shifts";
import { getSections } from "@/lib/data/sections";
import { getSectionPeople } from "@/lib/data/roster";
import { rosterSections } from "@/lib/roster";
import { closesAt, formatClock, shiftHours, WEEK_OFF } from "@/lib/shifts";
import { getEntrySummaries } from "@/lib/data/stock";
import { formatDate, formatDateLong, formatTime, getBusinessDate } from "@kg/core/dates";
import { ChangePinButton } from "@/components/change-pin";
import { nothingToDeclare } from "@/lib/cash-window";
import { can, canLockStock } from "@/lib/permissions";
import { officeWork } from "@/lib/work-tabs";
import { getQrSetting } from "@kg/qr/qr-setting";
import { QrStaffCard } from "@/components/qr/qr-staff-card";

export const metadata: Metadata = { title: "My duties" };

export default function StaffHomePage() {
  return (
    <Suspense fallback={<HomeSkeleton />}>
      <StaffHome />
    </Suspense>
  );
}

async function StaffHome() {
  const session = await requireStaff();
  const today = getBusinessDate();
  const { access } = session;
  const [countable, entries, mine, sections, people, dayShifts, cash, mode, change, gate, qr] = await Promise.all([
    getCountingSections(session.userId, today),
    getEntrySummaries(today, today),
    getMyShift(session.userId, today),
    getSections(),
    getSectionPeople(today),
    getRosterShifts(today),
    getCashHome(session),
    getTestMode(),
    getHandoverHome(session.userId),
    getEveningGate(today),
    getQrSetting(),
  ]);
  const office = officeWork(access, qr.enabled);
  const toClose = entries.filter((e) => dayStatus(e) === "COMPLETED").length;
  const testMode = mode.enabled;
  // Counting needs both: the role counts stock, and the section they are in today does.
  const counting = access.countsStock ? countable : [];
  const cashStatus = cash.status;
  // Change cash to answer, return or sort out comes first; then the admin's requests.
  const changeText =
    change.toAnswer > 0
      ? "Change cash received · action required"
      : change.rejected > 0
        ? "Change cash rejected · action required"
        : change.closed > 0
          ? "Change cash closed"
          : change.toReturn > 0 && cashStatus
            ? "Change cash to return"
            : null;
  const cashAction = cash.waiting !== null || cash.lockedNotice !== null || cash.rejectedVoucher || changeText !== null;
  const cashDay = cash.day;
  // From the roster's people per section (which also places permanent Kitchen staff with nothing set for the day).
  const myRoster = rosterSections(sections.filter((s) => (people.get(s.id) ?? []).includes(session.userId)));
  const mySections = myRoster.map((s) => s.name);
  // Where they are on duty without counting stock (the Box Office, or a role that does not count).
  const cashOnly = myRoster.filter((s) => !access.countsStock || !s.countsStock);
  // A role that declares no cash still answers what is waiting for them, and is asked if Vista shows them billing.
  const showCash = hasOwnCash(session, cash) || cashAction;
  const onlyCash = counting.length === 0 && cashOnly.length > 0;
  const weekOff = mine === WEEK_OFF;
  const shift = mine && mine !== WEEK_OFF ? mine : null;
  const stockCloses = shift && !testMode ? closesAt(shift, today, "stock") : null;
  // The evening closing waits for every section's morning closing: told to those who may fill it.
  const eveningWaits = !gate.open && counting.length > 0 && allowedCountShifts(shift?.worksAs).includes("EVENING");
  const mateIds = [...counting, ...cashOnly].flatMap((s) => people.get(s.id) ?? []).filter((id) => id !== session.userId);
  const names = await getNames([...new Set(mateIds)]);
  /** "Aron (M)": a team-mate with the short tag of their shift. */
  const mate = (id: string) => {
    const n = names.get(id);
    const tag = dayShifts[id]?.shortName;
    return n ? (tag ? `${n} (${tag})` : n) : null;
  };

  return (
    <div className="flex flex-1 flex-col">
      <header className="sticky top-0 z-30 border-b bg-card/90 backdrop-blur supports-backdrop-filter:bg-card/80">
        <div className="mx-auto flex h-16 max-w-3xl items-center justify-between gap-3 px-4">
          <Brand />
          <div className="flex items-center gap-2">
            <ChangePinButton />
            <LogoutButton iconOnly />
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-3xl flex-1 space-y-5 px-4 py-5 pb-16">
        <div>
          <p className="text-xs font-medium tracking-widest text-primary uppercase">{formatDateLong(today)}</p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight">Hi, {session.fullName.split(" ")[0]}</h1>
          <p className="text-sm text-muted-foreground">
            {session.roleName}
            {mySections.length > 0 && ` · ${mySections.join(" & ")}`} · Staff ID <span className="font-mono">{session.username}</span>
          </p>
          <p className="mt-2 inline-flex items-center gap-2 rounded-full border px-3 py-1 text-sm" data-testid="my-shift">
            <CalendarClock className="size-4 text-primary" />
            {weekOff ? (
              <span className="font-medium">Week off today</span>
            ) : shift ? (
              <>
                {shift.name} shift <span className="text-muted-foreground">· {shiftHours(shift)}</span>
              </>
            ) : (
              <span className="text-muted-foreground">No shift set for today</span>
            )}
          </p>
          {stockCloses && (
            <p className="mt-1.5 text-xs text-muted-foreground" data-testid="stock-closes">
              Stock entry closes {formatTime(stockCloses)}
            </p>
          )}
        </div>

        {can(access, "qr_orders") && (
          <Suspense fallback={null}>
            <QrStaffCard session={session} />
          </Suspense>
        )}

        {showCash && (
          <Link
            href="/staff/cash"
            data-testid="cash-link"
            className={
              cashAction
                ? "flex items-center gap-3 rounded-2xl border-2 border-warning/60 bg-warning/10 p-4 transition-colors hover:bg-warning/15"
                : "flex items-center gap-3 rounded-2xl border bg-card p-4 transition-colors hover:bg-muted/50"
            }
          >
            <Wallet className={cashAction ? "size-7 shrink-0 text-warning" : "size-7 shrink-0 text-primary"} />
            <div className="min-w-0 flex-1">
              <p className="font-semibold">Cash & card</p>
              <p className="text-sm text-muted-foreground">
                {changeText
                  ? changeText
                  : cash.waiting === "EDIT_PENDING"
                    ? "Correction awaiting your approval"
                    : cash.waiting === "LOCK_PENDING"
                      ? "Lock awaiting your confirmation"
                      : cash.lockedNotice
                        ? `Locked · ${cash.lockedNotice === today ? "today" : formatDate(cash.lockedNotice)}`
                        : cash.rejectedVoucher
                          ? "Voucher rejected · correct it and send it again"
                          : cashStatus
                            ? cashDay.businessDate === today
                              ? "Submitted"
                              : `Submitted · ${formatDate(cashDay.businessDate)}`
                            : nothingToDeclare(cashDay.state)
                              ? cashDay.state === "NO_CASH_SECTION"
                                ? "Not needed in your section today"
                                : "Not needed · no billing in Vista"
                              : cashDay.state === "WEEK_OFF"
                                ? "Week off"
                                : cashDay.state === "NOT_YET"
                                  ? `Opens ${formatClock(cashDay.shift!.startMinute)}`
                                  : cashDay.state === "CLOSED"
                                    ? `Closed ${formatTime(cashDay.closesAt)}`
                                    : `Due by ${formatTime(cashDay.closesAt)}`}
              </p>
              {(cash.waiting || cash.lockedNotice || cashStatus || !nothingToDeclare(cashDay.state)) && (
                <CashStatusBadge status={cash.waiting ?? (cash.lockedNotice ? "LOCKED" : cashStatus)} className="mt-1.5" />
              )}
            </div>
            <ChevronRight className="size-5 text-muted-foreground" />
          </Link>
        )}

        <section id="count" className="scroll-mt-20 space-y-2">
          <h2 className="text-sm font-medium text-muted-foreground">{onlyCash ? "Today's duty" : "Count stock"}</h2>
          {testMode && access.countsStock && (
            <p className="rounded-xl border border-warning/50 bg-warning/10 px-3 py-2 text-sm" data-testid="test-mode-pick">
              <b>Test mode</b> · all sections open
            </p>
          )}
          {onlyCash ? (
            <ul className="grid gap-2">
              {cashOnly.map((s) => {
                const mates = (people.get(s.id) ?? [])
                  .filter((id) => id !== session.userId)
                  .map(mate)
                  .filter(Boolean);
                return (
                  <li key={s.id} className="flex items-start gap-3 rounded-2xl border bg-card p-4" data-testid={`cash-only-${s.slug}`}>
                    <Ticket className="mt-0.5 size-6 shrink-0 text-primary" />
                    <div className="min-w-0 flex-1">
                      <p className="text-lg font-semibold">{s.name}</p>
                      <p className="text-sm text-muted-foreground">
                        {showCash && s.declaresCash ? "No stock counting. Declare your cash & card above." : "No stock counting here."}
                      </p>
                      <p className="mt-0.5 truncate text-sm text-muted-foreground">{mates.length ? `With ${mates.join(", ")}` : "Only you"}</p>
                    </div>
                  </li>
                );
              })}
            </ul>
          ) : counting.length === 0 ? (
            <div className="flex items-start gap-3 rounded-2xl border border-dashed p-5">
              <Info className="mt-0.5 size-5 shrink-0 text-muted-foreground" />
              <div>
                <p className="font-medium">{weekOff ? "Week off" : "No section assigned today"}</p>
                {!weekOff && (
                  <p className="mt-1 text-sm text-muted-foreground" data-testid="not-on-roster">
                    You can count only the sections you are on today&apos;s Duty Roster for. Ask the duty officer to add you with your shift and section; this
                    page opens it as soon as they do.
                  </p>
                )}
              </div>
              {/* Picks up a roster change without a reload, so a closer added late can start at once. */}
              {!weekOff && <AutoRefresh seconds={20} />}
            </div>
          ) : (
            <ul className="grid gap-2">
              {eveningWaits && (
                <li>
                  <EveningLocked pending={gate.pending} mine={counting.map((s) => s.slug)} compact />
                </li>
              )}
              {counting.map((s) => {
                const entryOf = (shift: CountShift) => entries.find((e) => e.sectionId === s.id && e.shift === shift);
                const mates = (people.get(s.id) ?? [])
                  .filter((id) => id !== session.userId)
                  .map(mate)
                  .filter(Boolean);
                return (
                  <li key={s.id} className="overflow-hidden rounded-2xl border bg-card">
                    <div className="px-4 pt-4 pb-3">
                      <p className="text-lg font-semibold">{s.name}</p>
                      <p className="truncate text-sm text-muted-foreground">
                        {testMode ? "Open to everyone in test mode" : mates.length ? `With ${mates.join(", ")}` : "Only you"}
                      </p>
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {COUNT_SHIFTS.map((shift) => (
                          <StatusBadge
                            key={shift}
                            status={dayStatus(entryOf(shift))}
                            label={
                              shift === "EVENING" && !gate.open && dayStatus(entryOf(shift)) === "PENDING"
                                ? "Evening: Opens after morning"
                                : `${shift === "MORNING" ? "Morning" : "Evening"}: ${DAY_STATUS_LABEL[dayStatus(entryOf(shift))]}`
                            }
                          />
                        ))}
                      </div>
                    </div>
                    <div className="grid grid-cols-2 border-t">
                      <Link
                        href={`/staff/${s.slug}`}
                        className="flex h-12 items-center justify-center gap-1.5 text-sm font-semibold text-primary transition-colors hover:bg-muted/50"
                      >
                        <ClipboardCheck className="size-4" /> Closing count
                      </Link>
                      <Link
                        href={`/staff/${s.slug}/receipts`}
                        className="flex h-12 items-center justify-center gap-1.5 border-l text-sm font-semibold text-primary transition-colors hover:bg-muted/50"
                        data-testid={`receipts-${s.slug}`}
                      >
                        <PackagePlus className="size-4" /> Receipt & Rejection
                      </Link>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {office.length > 0 && (
          <section className="space-y-2" data-testid="office-work">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-medium text-muted-foreground">Office work</h2>
              <Link href="/admin" className="text-sm font-medium text-primary hover:underline" data-testid="office-link">
                Dashboard
              </Link>
            </div>
            <ul className="grid gap-2">
              {office.map((a) => (
                <li key={a.key}>
                  <Link
                    href={a.href}
                    className="flex items-center gap-3 rounded-2xl border bg-card p-4 transition-colors hover:bg-muted/50"
                    data-testid={`office-${a.key}`}
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block font-semibold">{a.label}</span>
                      <span className="block text-sm text-muted-foreground">
                        {a.key === "closing" && toClose > 0
                          ? `${toClose} ${toClose === 1 ? "count" : "counts"} submitted today, ${canLockStock(access) ? "waiting for you to close" : "waiting to be closed"}`
                          : a.hint}
                      </span>
                    </span>
                    <ChevronRight className="size-5 shrink-0 text-muted-foreground" />
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}

        {access.countsStock && (
          <Link
            href="/staff/practice"
            data-testid="practice"
            className="flex items-center gap-3 rounded-2xl border border-dashed bg-card p-4 transition-colors hover:bg-muted/50"
          >
            <FlaskConical className="size-5 shrink-0 text-muted-foreground" />
            <div className="min-w-0 flex-1">
              <p className="font-medium">Practice counting</p>
              <p className="text-sm text-muted-foreground">Not recorded</p>
            </div>
            <ChevronRight className="size-5 text-muted-foreground" />
          </Link>
        )}
      </main>
    </div>
  );
}

function HomeSkeleton() {
  return (
    <div className="mx-auto w-full max-w-3xl space-y-4 px-4 py-5">
      <Skeleton className="h-10 w-40" />
      <Skeleton className="h-16 w-full rounded-2xl" />
      <Skeleton className="h-20 w-full rounded-2xl" />
      <Skeleton className="h-20 w-full rounded-2xl" />
    </div>
  );
}
