import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { CalendarDays, CalendarRange } from "lucide-react";
import { cn } from "cn";
import { PageHeader } from "@/components/page-header";
import { TableSkeleton } from "@/components/skeletons";
import { requireAdmin } from "@/lib/auth/dal";
import { getActiveStaff, getRoster, getStaffTeams } from "@/lib/data/allocation";
import { getPermanentStaff, getRosterRange } from "@/lib/data/roster";
import { getSections } from "@/lib/data/sections";
import { getWorkShifts } from "@/lib/data/shifts";
import { addDays, getBusinessDate, isIsoDate } from "@/lib/dates";
import { datesBetween, MAX_RANGE_DAYS, ROSTER_FUTURE_DAYS, ROSTER_PAST_DAYS, rosterSections, weekStart } from "@/lib/roster";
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
  await requireAdmin();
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
      <>
        <ViewTabs view="plan" />
        <RosterPlan key={`${from}:${to}`} today={today} from={from} to={to} minDate={minDate} maxDate={maxDate} range={range} />
      </>
    );
  }

  const raw = one(sp.date);
  const asked = raw && isIsoDate(raw) ? raw : addDays(today, 1);
  const date = asked < minDate || asked > maxDate ? addDays(today, 1) : asked;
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
    <>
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
    </>
  );
}

function ViewTabs({ view, date }: { view: "day" | "plan"; date?: string }) {
  const tabs = [
    { key: "day", label: "One day", hint: "set each person", href: date ? `/admin/roster?date=${date}` : "/admin/roster", icon: CalendarDays },
    { key: "plan", label: "Plan dates", hint: "week, custom dates, PDF", href: "/admin/roster?view=plan", icon: CalendarRange },
  ] as const;
  return (
    <nav className="mb-4 grid grid-cols-2 gap-1 rounded-xl border bg-card p-1 sm:inline-grid sm:w-auto" aria-label="Roster view">
      {tabs.map((t) => (
        <Link
          key={t.key}
          href={t.href}
          aria-current={view === t.key ? "page" : undefined}
          data-testid={`roster-view-${t.key}`}
          className={cn(
            "flex items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-medium",
            view === t.key ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted",
          )}
        >
          <t.icon className="size-4" />
          <span>
            {t.label}
            <span className={cn("hidden text-xs font-normal sm:inline", view === t.key ? "opacity-80" : "opacity-70")}> · {t.hint}</span>
          </span>
        </Link>
      ))}
    </nav>
  );
}
