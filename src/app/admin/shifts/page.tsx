import type { Metadata } from "next";
import { Suspense } from "react";
import { PageHeader } from "@/components/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { requireAdmin } from "@/lib/auth/dal";
import { getShiftUsage, getWorkShifts } from "@/lib/data/shifts";
import { getBusinessDate } from "@/lib/dates";
import { ShiftsManager } from "./shifts-manager";

export const metadata: Metadata = { title: "Shifts" };

export default function ShiftsPage() {
  return (
    <>
      <PageHeader
        title="Shifts"
        description="The shifts you put people on in the Daily Roster: their hours, what they work as, and how long after the shift staff can still declare cash and enter stock."
      />
      <Suspense fallback={<Skeleton className="h-96 rounded-2xl" />}>
        <Shifts />
      </Suspense>
    </>
  );
}

async function Shifts() {
  await requireAdmin();
  const [shifts, usage] = await Promise.all([getWorkShifts(), getShiftUsage()]);
  return <ShiftsManager shifts={shifts} usage={usage} today={getBusinessDate()} />;
}
