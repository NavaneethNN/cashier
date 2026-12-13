import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { CalendarClock, ChevronRight, ClipboardCheck, ClipboardList, Info, FlaskConical, PackagePlus, Wallet } from "lucide-react";
import { CashStatusBadge } from "@/components/cash";
import { getCashHome } from "@/lib/data/cash";
import { Brand } from "@/components/brand";
import { LogoutButton } from "@/components/logout-button";
import { StatusBadge } from "@/components/status-badge";
import { Skeleton } from "@/components/ui/skeleton";
import { countersBySection, dutiesOf } from "@/lib/allocation";
import { getCountingSections, requireStaff } from "@/lib/auth/dal";
import { DAY_STATUS_LABEL, dayStatus } from "@/lib/constants";
import { COUNT_SHIFTS, type CountShift } from "@/lib/count-shift";
import { getDayAllocations, getNames, getRoster, getTeamsOf } from "@/lib/data/allocation";
import { getTestMode } from "@/lib/data/mode";
import { getMyShift } from "@/lib/data/shifts";
import { getSections } from "@/lib/data/sections";
import { getFixedTeams } from "@/lib/data/section-staff";
import { closesAt, formatClock, shiftHours, WEEK_OFF } from "@/lib/shifts";
import { getEntrySummaries } from "@/lib/data/stock";
import { addDays, formatDate, formatDateLong, formatTime, getBusinessDate } from "@/lib/dates";
import { ChangePinButton } from "./change-pin";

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
  const tomorrow = addDays(today, 1);
  const isTL = session.role === "TL";
  const [counting, sheets, entries, mine, myTeams, sections, teamsTomorrow, sheetsTomorrow, cash, mode] = await Promise.all([
    getCountingSections(session.userId, today),
    getDayAllocations(today),
    getEntrySummaries(today, today),
    getMyShift(session.userId, today),
    getTeamsOf(session.userId, today),
    getSections(),
    // A TL can allocate tomorrow as soon as the admin puts them in a team for it.
    isTL ? getTeamsOf(session.userId, tomorrow) : Promise.resolve([] as string[]),
    isTL ? getDayAllocations(tomorrow) : Promise.resolve([]),
    getCashHome(session.userId),
    getTestMode(),
  ]);
  const testMode = mode.enabled;
  const cashStatus = cash.status;
  const cashAction = cash.waiting !== null || cash.lockedNotice !== null;
  const cashDay = cash.day;
  const cashDayLabel = cashDay.businessDate === today ? "today's" : `${formatDate(cashDay.businessDate)}'s`;
  const sheetName = (id: string) => sections.find((s) => s.id === id)?.name ?? "";
  const many = sheets.length > 1;
  const duties = sheets.flatMap((a) => dutiesOf(a.data, session.userId, many ? sheetName(a.sheetId) : undefined));
  const teams = new Map<string, Set<string>>();
  for (const a of sheets) for (const [sid, ids] of countersBySection(a.data)) teams.set(sid, new Set([...(teams.get(sid) ?? []), ...ids]));
  // The Kitchen's team-mates: the admin's every-day staff, less anyone on week off today.
  if (counting.length > 0) {
    const refs = sections.filter((s) => s.isActive).map(({ id, slug, name }) => ({ id, slug, name }));
    const [fixed, roster] = await Promise.all([getFixedTeams(refs), getRoster(today)]);
    for (const t of fixed) teams.set(t.section.id, new Set(t.members.filter((m) => roster[m.id] !== WEEK_OFF).map((m) => m.id)));
  }
  const weekOff = mine === WEEK_OFF;
  const shift = mine && mine !== WEEK_OFF ? mine : null;
  const stockCloses = shift && !testMode ? closesAt(shift, today, "stock") : null;
  const allocationDays = [
    { date: today, label: "Today", teams: myTeams, done: sheets.filter((a) => myTeams.includes(a.sheetId)).length },
    { date: tomorrow, label: "Tomorrow", teams: teamsTomorrow, done: sheetsTomorrow.filter((a) => teamsTomorrow.includes(a.sheetId)).length },
  ].filter((d) => isTL && d.teams.length > 0);
  const mateIds = counting.flatMap((s) => [...(teams.get(s.id) ?? [])]).filter((id) => id !== session.userId);
  const names = await getNames([...new Set(mateIds)]);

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
            {isTL ? "Team Leader" : "Associate"}
            {myTeams.length > 0 && ` · ${myTeams.map(sheetName).filter(Boolean).join(" & ")} team`} · Staff ID{" "}
            <span className="font-mono">{session.username}</span>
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
              Stock entry for your shift closes at {formatTime(stockCloses)}.
            </p>
          )}
        </div>

        {allocationDays.map((d) => (
          <Link
            key={d.date}
            href={d.date === today ? "/allocation" : `/allocation?date=${d.date}`}
            data-testid={`allocate-${d.label.toLowerCase()}`}
            className="flex items-center gap-3 rounded-2xl border border-primary/40 bg-primary/10 p-4 transition-colors hover:bg-primary/15"
          >
            <ClipboardList className="size-7 shrink-0 text-primary" />
            <div className="min-w-0 flex-1">
              <p className="font-semibold">
                Duty allocation · {d.label}
                <span className="font-normal text-muted-foreground"> · {d.teams.map(sheetName).filter(Boolean).join(" & ")}</span>
              </p>
              <p className="text-sm text-muted-foreground">
                {d.done === d.teams.length
                  ? `${d.label}'s allocation is ready — edit or download the PDF.`
                  : `${d.label}'s allocation is not done yet.`}
              </p>
            </div>
            <ChevronRight className="size-5 text-muted-foreground" />
          </Link>
        ))}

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
              {cash.waiting === "EDIT_PENDING"
                ? "The admin corrected your cash: please check and approve."
                : cash.waiting === "LOCK_PENDING"
                  ? "The admin is locking your cash: please check and press OK."
                  : cash.lockedNotice
                    ? `The admin locked your cash for ${cash.lockedNotice === today ? "today" : formatDate(cash.lockedNotice)}. See the result.`
                    : cashStatus
                    ? cashDay.businessDate === today
                      ? "Today's cash is submitted. See your history."
                      : `Your cash for ${formatDate(cashDay.businessDate)} is submitted. See your history.`
                    : cashDay.state === "WEEK_OFF"
                      ? "Week off today: no cash and card to declare. See your history."
                      : cashDay.state === "NOT_YET"
                        ? `Opens when your shift starts, at ${formatClock(cashDay.shift!.startMinute)}.`
                        : cashDay.state === "CLOSED"
                          ? `Closed at ${formatTime(cashDay.closesAt)}. Ask the admin to reopen it if you have not declared.`
                          : `Declare ${cashDayLabel} cash and card by ${formatTime(cashDay.closesAt)}.`}
            </p>
            <CashStatusBadge status={cash.waiting ?? (cash.lockedNotice ? "LOCKED" : cashStatus)} className="mt-1.5" />
          </div>
          <ChevronRight className="size-5 text-muted-foreground" />
        </Link>

        <section className="space-y-2">
          <h2 className="text-sm font-medium text-muted-foreground">Count stock</h2>
          {testMode && (
            <p className="rounded-xl border border-warning/50 bg-warning/10 px-3 py-2 text-sm" data-testid="test-mode-pick">
              <b>Test mode:</b> every section is open to you. Choose the one you are counting.
            </p>
          )}
          {counting.length === 0 ? (
            <div className="flex items-start gap-3 rounded-2xl border border-dashed p-5">
              <Info className="mt-0.5 size-5 shrink-0 text-muted-foreground" />
              <div>
                <p className="font-medium">You are not allocated to a counting section today.</p>
                <p className="text-sm text-muted-foreground">
                  {isTL ? "Add yourself to a section in the duty allocation to count it." : "Ask your TL to add you to today's duty allocation."}
                </p>
              </div>
            </div>
          ) : (
            <ul className="grid gap-2">
              {counting.map((s) => {
                const entryOf = (shift: CountShift) => entries.find((e) => e.sectionId === s.id && e.shift === shift);
                const mates = [...(teams.get(s.id) ?? [])].filter((id) => id !== session.userId).map((id) => names.get(id)).filter(Boolean);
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
                            label={`${shift === "MORNING" ? "Morning" : "Evening"}: ${DAY_STATUS_LABEL[dayStatus(entryOf(shift))]}`}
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

        <section className="space-y-2" data-testid="practice">
          <h2 className="text-sm font-medium text-muted-foreground">Practice counting</h2>
          <div className="rounded-2xl border bg-card p-4">
            <p className="flex items-start gap-2 text-sm text-muted-foreground">
              <FlaskConical className="mt-0.5 size-4 shrink-0 text-warning" />
              Try a count exactly like the real one. Practice counts stay on your phone and are never sent to the admin.
            </p>
            <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
              {sections
                .filter((s) => s.isActive)
                .map((s) => (
                  <Link
                    key={s.id}
                    href={`/staff/practice/${s.slug}`}
                    className="flex h-11 items-center justify-center rounded-xl border bg-background text-sm font-medium transition-colors hover:bg-muted"
                  >
                    {s.name}
                  </Link>
                ))}
            </div>
          </div>
        </section>

        {duties.length > 0 && (
          <section className="space-y-2">
            <h2 className="text-sm font-medium text-muted-foreground">Your duties today</h2>
            <ul className="divide-y rounded-2xl border bg-card">
              {duties.map((d) => (
                <li key={d} className="flex items-center gap-3 px-4 py-3 text-sm">
                  <CalendarClock className="size-4 shrink-0 text-primary" />
                  {d}
                </li>
              ))}
            </ul>
          </section>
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
