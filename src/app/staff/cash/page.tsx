import type { Metadata } from "next";
import { Suspense } from "react";
import { requireStaff } from "@/lib/auth/dal";
import { CashScreen, CashSkeleton } from "./cash-screen";
import { StaffCashShell } from "./staff-cash-shell";

export const metadata: Metadata = { title: "Cash & card" };

export default function StaffCashPage() {
  return (
    <StaffCashShell back="/staff" backLabel="Back to my duties">
      <Suspense fallback={<CashSkeleton />}>
        <StaffCash />
      </Suspense>
    </StaffCashShell>
  );
}

async function StaffCash() {
  const session = await requireStaff();
  return <CashScreen session={session} historyHref="/staff/cash/history" />;
}
