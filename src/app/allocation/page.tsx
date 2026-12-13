import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ChevronLeft, Users } from "lucide-react";
import { Brand } from "@/components/brand";
import { LogoutButton } from "@/components/logout-button";
import { Skeleton } from "@/components/ui/skeleton";
import { requireAllocator, sessionHome } from "@/lib/auth/dal";
import { rowScopeFor, teamSections } from "@/lib/allocation";
import { getActiveStaff, getDayAllocations, getRecentAllocations, getRoster, getShifts, getStaffTeams } from "@/lib/data/allocation";
import { getSections } from "@/lib/data/sections";
import { fixedSectionsOf, getFixedTeams } from "@/lib/data/section-staff";
import { getRosterShifts } from "@/lib/data/shifts";
import { shiftHours, WEEK_OFF } from "@/lib/shifts";
import { addDays, formatDate, getBusinessDate, isIsoDate } from "@/lib/dates";
import { Board } from "./board";

export const metadata: Metadata = { title: "Duty allocation" };

/** Same window as the save action. */
const PAST_DAYS = 1;
const FUTURE_DAYS = 14;

export default function AllocationPage({ searchParams }: PageProps<"/allocation">) {
  return (
    <Suspense fallback={<AllocationSkeleton />}>
      <Allocation searchParams={searchParams} />
    </Suspense>
  );
}

async function Allocation({ searchParams }: Pick<PageProps<"/allocation">, "searchParams">) {
  const session = await requireAllocator();
  const today = getBusinessDate();
  const raw = (await searchParams).date;
  const asked = typeof raw === "string" && isIsoDate(raw) ? raw : today;
  const date = asked < addDays(today, -PAST_DAYS) || asked > addDays(today, FUTURE_DAYS) ? today : asked;

  const [allSections, teams, day, staff, shifts, rosterShifts, roster] = await Promise.all([
    getSections(),
    getStaffTeams(date),
    getDayAllocations(date),
    getActiveStaff(),
    getShifts(date),
    getRosterShifts(date),
    getRoster(date),
  ]);
  const shiftNames = Object.fromEntries(Object.entries(rosterShifts).map(([id, s]) => [id, { name: s.name, short: s.shortName, hours: shiftHours(s) }]));
  const sections = allSections.filter((s) => s.isActive).map(({ id, slug, name }) => ({ id, slug, name }));
  // The Kitchen's staff are kept by the admin for every day: not on the team sheets.
  const fixedTeams = await getFixedTeams(sections);
  const inFixed = fixedSectionsOf(fixedTeams);
  // The admin sees every team's sheet; a TL only their own team(s).
  const mine = session.role === "ADMIN" ? null : new Set(teams.get(session.userId) ?? []);
  const sheets = teamSections(sections).filter((t) => !mine || mine.has(t.section.id));
  const askedTeam = (await searchParams).team;
  const sheet = sheets.find((t) => t.section.slug === askedTeam) ?? sheets[0];

  const header = (
    <header className="sticky top-0 z-30 border-b bg-card/90 backdrop-blur supports-backdrop-filter:bg-card/80">
      <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-3 px-4">
        <div className="flex min-w-0 items-center gap-1">
          <Link
            href={sessionHome(session)}
            className="-ml-2 flex size-10 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground"
            aria-label="Back"
          >
            <ChevronLeft className="size-5" />
          </Link>
          <Brand />
        </div>
        <LogoutButton iconOnly />
      </div>
    </header>
  );

  if (!sheet) {
    return (
      <div className="flex flex-1 flex-col">
        {header}
        <main className="mx-auto w-full max-w-xl flex-1 px-4 py-10">
          <div className="space-y-2 rounded-2xl border border-dashed p-6 text-center">
            <Users className="mx-auto size-8 text-muted-foreground" />
            <p className="font-medium">You are not in a team on {formatDate(date)}</p>
            <p className="text-sm text-muted-foreground">The admin puts you in the Lobby or Gold team for the day on the daily roster. You can then allocate duties for your team.</p>
            <div className="flex justify-center gap-2 pt-2">
              {[
                { d: today, label: "Today" },
                { d: addDays(today, 1), label: "Tomorrow" },
              ].map((c) => (
                <Link
                  key={c.d}
                  href={c.d === today ? "/allocation" : `/allocation?date=${c.d}`}
                  aria-current={c.d === date ? "page" : undefined}
                  className={`rounded-lg border px-3 py-1.5 text-sm ${c.d === date ? "border-primary bg-primary/15 text-primary" : "text-muted-foreground hover:bg-muted"}`}
                >
                  {c.label}
                </Link>
              ))}
            </div>
          </div>
        </main>
      </div>
    );
  }

  const history = await getRecentAllocations(date, sheet.section.id);
  const stored = day.find((a) => a.sheetId === sheet.section.id) ?? null;
  const other = day.find((a) => a.sheetId !== sheet.section.id) ?? null;
  const members = staff.filter((s) => !inFixed.has(s.id) && (teams.get(s.id) ?? []).includes(sheet.section.id));
  const shared = members.filter((s) => (teams.get(s.id) ?? []).length > 1).map((s) => s.id);

  return (
    <div className="flex flex-1 flex-col">
      {header}
      <Board
        key={`${date}:${sheet.section.id}:${stored?.version ?? "new"}`}
        today={today}
        date={date}
        minDate={addDays(today, -PAST_DAYS)}
        maxDate={addDays(today, FUTURE_DAYS)}
        sheet={{ id: sheet.section.id, slug: sheet.section.slug, name: sheet.section.name, kind: sheet.kind }}
        tabs={sheets.map((t) => ({ slug: t.section.slug, name: t.section.name }))}
        initial={stored ? { data: stored.data, version: stored.version, updatedByName: stored.updatedByName } : null}
        previous={history[0] ?? null}
        history={history}
        other={other?.data ?? null}
        members={members}
        shared={shared}
        shifts={shifts}
        shiftNames={shiftNames}
        sections={sections}
        fixed={fixedTeams.map((t) => ({
          id: t.section.id,
          name: t.section.name,
          people: t.members.filter((m) => roster[m.id] !== WEEK_OFF).map((m) => m.fullName),
        }))}
        rowScope={rowScopeFor(session.role, shifts[session.userId])}
      />
    </div>
  );
}

function AllocationSkeleton() {
  return (
    <div className="mx-auto w-full max-w-7xl space-y-4 px-4 py-5">
      <Skeleton className="h-10 w-64" />
      <div className="grid gap-4 lg:grid-cols-[18rem_1fr]">
        <Skeleton className="h-96 rounded-2xl" />
        <Skeleton className="h-96 rounded-2xl" />
      </div>
    </div>
  );
}
