import type { Metadata } from "next";
import { Suspense } from "react";
import { PageHeader } from "@/components/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { requireAdmin } from "@/lib/auth/dal";
import { getStaffAccounts } from "@/lib/data/accounts";
import { formatDateTime } from "@/lib/dates";
import { StaffManager } from "./staff-manager";

export const metadata: Metadata = { title: "Staff" };

export default function StaffAdminPage() {
  return (
    <>
      <PageHeader
        title="Staff"
        description="Every TL and associate signs in with their own 4-digit Staff ID and a PIN they choose themselves the first time they sign in. TLs also do the duty allocation for their team; teams and shifts are set daily on the Daily roster."
      />
      <Suspense fallback={<Skeleton className="h-96 rounded-2xl" />}>
        <Staff />
      </Suspense>
    </>
  );
}

async function Staff() {
  await requireAdmin();
  const staff = await getStaffAccounts();
  return (
    <StaffManager
      takenIds={staff.map((s) => s.username)}
      staff={staff.map((s) => ({
        id: s.id,
        username: s.username,
        fullName: s.fullName,
        role: s.role,
        isActive: s.isActive,
        hasPin: s.hasPin,
        pinChangedAt: formatDateTime(s.passwordChangedAt),
      }))}
    />
  );
}
