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
        description="Every TL and associate signs in with their own 4-digit Staff ID and PIN. TLs also do the duty allocation for their team; teams and shifts are set daily on the Daily roster."
      />
      <Suspense fallback={<Skeleton className="h-96 rounded-2xl" />}>
        <Staff />
      </Suspense>
    </>
  );
}

/** The next free Staff ID, counting up from 1001. */
function suggestId(taken: Set<string>): string {
  const numbers = [...taken].map(Number).filter((n) => n >= 1001 && n <= 9999);
  let next = numbers.length ? Math.max(...numbers) + 1 : 1001;
  if (next > 9999) next = 1001;
  while (taken.has(String(next)) && next <= 9999) next++;
  return next <= 9999 ? String(next) : "";
}

async function Staff() {
  await requireAdmin();
  const staff = await getStaffAccounts();
  return (
    <StaffManager
      suggestedId={suggestId(new Set(staff.map((s) => s.username)))}
      staff={staff.map((s) => ({
        id: s.id,
        username: s.username,
        fullName: s.fullName,
        role: s.role,
        isActive: s.isActive,
        pinChangedAt: formatDateTime(s.passwordChangedAt),
      }))}
    />
  );
}
