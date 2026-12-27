import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { CalendarDays, CalendarRange } from "lucide-react";
import { cn } from "cn";
import { PageHeader } from "@/components/page-header";
import { TableSkeleton } from "@/components/skeletons";
import { PermitProvider } from "@/components/permit";
import { requirePermission } from "@/lib/auth/dal";
import { getActiveStaff, getRoster, getStaffTeams } from "@/lib/data/allocation";
import { getPermanentStaff, getRosterRange } from "@/lib/data/roster";
import { getSections } from "@/lib/data/sections";
import { getWorkShifts } from "@/lib/data/shifts";
import { addDays, getBusinessDate, isIsoDate } from "@kg/core/dates";
import { datesBetween, MAX_RANGE_DAYS, ROSTER_FUTURE_DAYS, ROSTER_PAST_DAYS, rosterDayDate, rosterSections, weekStart } from "@/lib/roster";
import { RosterBoard } from "./roster-board";
import { RosterPlan } from "./roster-plan";

export const metadata: Metadata = { title: "Duty roster" };

export default function RosterPage({ searchParams }: PageProps<"/admin/roster">) {
  return (
    <>
      <PageHeader
        title="Duty Roster"
      />
      <Suspense fallback={<TableSkeleton rows={6} columns={6} />}>
        <Roster searchParams={searchParams} />
      </Suspense>
    </>
  );
}

const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);

async function Roster({ searchParams }: Pick<PageProps<"/admin/roster">, "searchParams">) {
  const session = await requirePermission("roster");
  const sp = await searchParams;
  const today = getBusinessDate();
  const minDate = addDays(today, -ROSTER_PAST_DAYS);
  const maxDate = addDays(today, ROSTER_FUTURE_DAYS);
  const view = one(sp.view) === "plan" ? "plan" : "day";

  if (view === "plan") {
    // Any range (past ones can be viewed and printed), at most a month; this week by default.
    let from = one(sp.from) ?? "";
    let to = one(sp.to) ?? "";
    if (!isIsoDate(from)) from = weekStart(today);
    if (!isIsoDate(to) || to < from) to = addDays(from, 6);
    if (datesBetween(from, to).length > MAX_RANGE_DAYS) to = addDays(from, MAX_RANGE_DAYS - 1);
    const range = await getRosterRange(from, to);
    return (
      <PermitProvider access={session.access} area="roster">
        <ViewTabs view="plan" />
        <RosterPlan key={`${from}:${to}`} today={today} from={from} to={to} minDate={minDate} maxDate={maxDate} range={range} />
      </PermitProvider>
    );
  }

  const date = rosterDayDate(one(sp.date), today);
  const [staff, teams, shifts, sections, workShifts, permanent] = await Promise.all([
    getActiveStaff(),
    getStaffTeams(date),
    getRoster(date),
    getSections(),
    getWorkShifts(),
    getPermanentStaff(),
  ]);
  const offered = rosterSections(sections);
  const onDay = new Set(Object.values(shifts));
  return (
    <PermitProvider access={session.access} area="roster">
      <ViewTabs view="day" date={date} />
      <RosterBoard
        key={date}
        today={today}
        date={date}
        minDate={minDate}
        maxDate={maxDate}
        sections={offered.map(({ id, slug, name }) => ({ id, slug, name }))}
        shifts={workShifts.filter((s) => s.isActive || onDay.has(s.id))}
        staff={staff}
        initialTeams={Object.fromEntries(teams)}
        initialShifts={shifts}
        initialPermanent={Object.fromEntries(permanent)}
      />
    </PermitProvider>
  );
}

function ViewTabs({ view, date }: { view: "day" | "plan"; date?: string }) {
  const tabs = [
    { key: "day", label: "One day", hint: "set each person", href: date ? `/admin/roster?date=${date}` : "/admin/roster", icon: CalendarDays },
    { key: "plan", label: "Plan dates", hint: "week, custom dates, PDF", href: "/admin/roster?view=plan", icon: CalendarRange },
  ] as const;
  return (
    <nav className="-mt-2 mb-1 flex gap-1 border-b" aria-label="Roster view">
      {tabs.map((t) => (
        <Link
          key={t.key}
          href={t.href}
          aria-current={view === t.key ? "page" : undefined}
          data-testid={`roster-view-${t.key}`}
          className={cn(
            "-mb-px flex items-center gap-2 border-b-2 px-3 py-2.5 text-sm font-medium transition-colors",
            view === t.key ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:border-border hover:text-foreground",
          )}
        >
          <t.icon className={cn("size-4", view === t.key && "text-primary")} />
          {t.label}
          <span className="hidden text-xs font-normal text-muted-foreground sm:inline">{t.hint}</span>
        </Link>
      ))}
    </nav>
  );
}
