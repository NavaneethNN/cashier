import type { Metadata } from "next";
import { Suspense } from "react";
import { PageHeader } from "@/components/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { teamSections } from "@/lib/allocation";
import { requireAdmin } from "@/lib/auth/dal";
import { getActiveStaff, getShifts, getStaffTeams } from "@/lib/data/allocation";
import { getSections } from "@/lib/data/sections";
import { addDays, getBusinessDate, isIsoDate } from "@/lib/dates";
import { ShiftBoard } from "./shift-board";

export const metadata: Metadata = { title: "Shifts" };

const PAST_DAYS = 1;
const FUTURE_DAYS = 14;

export default function ShiftsPage({ searchParams }: PageProps<"/admin/shifts">) {
  return (
    <>
      <PageHeader
        title="Shifts"
        description="Set each person's shift for the day: Morning 9 AM – 6 PM, Mid 12 PM – 9 PM, Evening 5 PM – 3 AM. TLs then allocate duties within these shifts."
      />
      <Suspense fallback={<Skeleton className="h-96 rounded-2xl" />}>
        <Shifts searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function Shifts({ searchParams }: Pick<PageProps<"/admin/shifts">, "searchParams">) {
  await requireAdmin();
  const today = getBusinessDate();
  const raw = (await searchParams).date;
  const asked = typeof raw === "string" && isIsoDate(raw) ? raw : addDays(today, 1);
  const date = asked < addDays(today, -PAST_DAYS) || asked > addDays(today, FUTURE_DAYS) ? addDays(today, 1) : asked;
  const [staff, teams, shifts, sections] = await Promise.all([getActiveStaff(), getStaffTeams(), getShifts(date), getSections()]);
  const teamList = teamSections(sections).map((t) => ({ id: t.section.id, name: t.section.name }));
  return (
    <ShiftBoard
      key={date}
      today={today}
      date={date}
      minDate={addDays(today, -PAST_DAYS)}
      maxDate={addDays(today, FUTURE_DAYS)}
      teams={teamList}
      staff={staff.map((s) => ({ ...s, teams: teams.get(s.id) ?? [] }))}
      shifts={shifts}
    />
  );
}
