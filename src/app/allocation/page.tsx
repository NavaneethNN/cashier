import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ChevronLeft } from "lucide-react";
import { Brand } from "@/components/brand";
import { LogoutButton } from "@/components/logout-button";
import { Skeleton } from "@/components/ui/skeleton";
import { requireAllocator, sessionHome } from "@/lib/auth/dal";
import { getActiveStaff, getAllocation, getRecentAllocations } from "@/lib/data/allocation";
import { getSections } from "@/lib/data/sections";
import { addDays, getBusinessDate, isIsoDate } from "@/lib/dates";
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

  const [stored, history, staff, allSections] = await Promise.all([
    getAllocation(date),
    getRecentAllocations(date),
    getActiveStaff(),
    getSections(),
  ]);
  const sections = allSections.filter((s) => s.isActive).map(({ id, slug, name }) => ({ id, slug, name }));

  return (
    <div className="flex flex-1 flex-col">
      <header className="sticky top-0 z-30 border-b bg-background/90 backdrop-blur supports-backdrop-filter:bg-background/70">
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
      <Board
        key={`${date}:${stored?.version ?? "new"}`}
        today={today}
        date={date}
        minDate={addDays(today, -PAST_DAYS)}
        maxDate={addDays(today, FUTURE_DAYS)}
        initial={stored ? { data: stored.data, version: stored.version, updatedByName: stored.updatedByName } : null}
        previous={history[0] ?? null}
        history={history}
        staff={staff}
        sections={sections}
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
