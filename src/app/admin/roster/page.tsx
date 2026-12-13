import type { Metadata } from "next";
import { Suspense } from "react";
import { PageHeader } from "@/components/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { requireAdmin } from "@/lib/auth/dal";
import { getActiveStaff, getRoster, getStaffTeams } from "@/lib/data/allocation";
import { getSections } from "@/lib/data/sections";
import { getFixedTeams } from "@/lib/data/section-staff";
import { getWorkShifts } from "@/lib/data/shifts";
import { addDays, getBusinessDate, isIsoDate } from "@/lib/dates";
import { rosterSections } from "@/lib/roster";
import { WEEK_OFF } from "@/lib/shifts";
import { RosterBoard } from "./roster-board";

export const metadata: Metadata = { title: "Daily roster" };

const PAST_DAYS = 1;
const FUTURE_DAYS = 14;

export default function RosterPage({ searchParams }: PageProps<"/admin/roster">) {
  return (
    <>
      <PageHeader
        title="Daily Roster"
        description="All allocation is done here. Each day, tap a section (Lobby, Lounge, Gold or Kitchen) and a shift for everyone, or Week off. Staff count only the sections they are in that day. Copy the previous day and change only what differs; the table beside the list shows who is where. Shifts and their hours are set in Admin → Shifts."
      />
      <Suspense fallback={<Skeleton className="h-96 rounded-2xl" />}>
        <Roster searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function Roster({ searchParams }: Pick<PageProps<"/admin/roster">, "searchParams">) {
  await requireAdmin();
  const today = getBusinessDate();
  const raw = (await searchParams).date;
  const asked = typeof raw === "string" && isIsoDate(raw) ? raw : addDays(today, 1);
  const date = asked < addDays(today, -PAST_DAYS) || asked > addDays(today, FUTURE_DAYS) ? addDays(today, 1) : asked;
  const [staff, teams, shifts, sections, workShifts] = await Promise.all([getActiveStaff(), getStaffTeams(date), getRoster(date), getSections(), getWorkShifts()]);
  const offered = rosterSections(sections);
  // The old Kitchen every-day list: a hint on the row of anyone on it with no section on this day.
  const fixed = await getFixedTeams(offered.map(({ id, slug, name }) => ({ id, slug, name })));
  const usualSection = Object.fromEntries(
    fixed.flatMap((t) => t.members.filter((m) => !teams.get(m.id)?.length && shifts[m.id] !== WEEK_OFF).map((m) => [m.id, t.section.id] as const)),
  );
  const onDay = new Set(Object.values(shifts));
  return (
    <RosterBoard
      key={date}
      today={today}
      date={date}
      minDate={addDays(today, -PAST_DAYS)}
      maxDate={addDays(today, FUTURE_DAYS)}
      sections={offered.map(({ id, slug, name }) => ({ id, slug, name }))}
      shifts={workShifts.filter((s) => s.isActive || onDay.has(s.id))}
      staff={staff}
      initialTeams={Object.fromEntries(teams)}
      initialShifts={shifts}
      usualSection={usualSection}
    />
  );
}
