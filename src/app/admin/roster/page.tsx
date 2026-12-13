import type { Metadata } from "next";
import { Suspense } from "react";
import { PageHeader } from "@/components/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { teamSections } from "@/lib/allocation";
import { requireAdmin } from "@/lib/auth/dal";
import { getActiveStaff, getRoster, getStaffTeams } from "@/lib/data/allocation";
import { getSections } from "@/lib/data/sections";
import { getFixedTeams } from "@/lib/data/section-staff";
import { getWorkShifts } from "@/lib/data/shifts";
import { addDays, getBusinessDate, isIsoDate } from "@/lib/dates";
import { RosterBoard } from "./roster-board";

export const metadata: Metadata = { title: "Daily roster" };

const PAST_DAYS = 1;
const FUTURE_DAYS = 14;

export default function RosterPage({ searchParams }: PageProps<"/admin/roster">) {
  return (
    <>
      <PageHeader
        title="Daily Roster"
        description="Each day, tap a team and a shift for everyone, or Week off. Copy the previous day and change only what differs. TLs then allocate duties for their team. The Kitchen's staff are set once, for every day. Shifts and their hours are set in Admin → Shifts."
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
  const refs = sections.filter((s) => s.isActive).map(({ id, slug, name }) => ({ id, slug, name }));
  const fixed = await getFixedTeams(refs);
  const onDay = new Set(Object.values(shifts));
  return (
    <RosterBoard
      key={date}
      today={today}
      date={date}
      minDate={addDays(today, -PAST_DAYS)}
      maxDate={addDays(today, FUTURE_DAYS)}
      teams={teamSections(sections).map((t) => ({ id: t.section.id, name: t.section.name }))}
      fixed={fixed.map((t) => ({ id: t.section.id, name: t.section.name, members: t.members.map((m) => m.id) }))}
      shifts={workShifts.filter((s) => s.isActive || onDay.has(s.id))}
      staff={staff}
      initialTeams={Object.fromEntries(teams)}
      initialShifts={shifts}
    />
  );
}
