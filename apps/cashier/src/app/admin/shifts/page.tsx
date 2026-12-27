import type { Metadata } from "next";
import { Suspense } from "react";
import { PageHeader } from "@/components/page-header";
import { TableSkeleton } from "@/components/skeletons";
import { PermitProvider } from "@/components/permit";
import { requirePermission } from "@/lib/auth/dal";
import { getShiftUsage, getWorkShifts } from "@/lib/data/shifts";
import { getBusinessDate } from "@kg/core/dates";
import { ShiftsManager } from "./shifts-manager";

export const metadata: Metadata = { title: "Shifts" };

export default function ShiftsPage() {
  return (
    <>
      <PageHeader
        title="Shifts"
      />
      <Suspense fallback={<TableSkeleton rows={5} columns={4} />}>
        <Shifts />
      </Suspense>
    </>
  );
}

async function Shifts() {
  const session = await requirePermission("shifts");
  const [shifts, usage] = await Promise.all([getWorkShifts(), getShiftUsage()]);
  return (
    <PermitProvider access={session.access} area="shifts">
      <ShiftsManager shifts={shifts} usage={usage} today={getBusinessDate()} />
    </PermitProvider>
  );
}
