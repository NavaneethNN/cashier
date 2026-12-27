import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { requireStaff } from "@/lib/auth/dal";
import { getCashHome, hasOwnCash } from "@/lib/data/cash";
import { StaffCashShell } from "../staff-cash-shell";
import { OwnHistory, OwnHistorySkeleton } from "../own-history";

export const metadata: Metadata = { title: "Cash history" };

export default function StaffCashHistoryPage({ searchParams }: PageProps<"/staff/cash/history">) {
  return (
    <StaffCashShell back="/staff/cash" backLabel="Back to cash & card">
      <div className="space-y-1">
        <h1 className="text-xl font-semibold">Cash history</h1>
        <p className="text-sm text-muted-foreground">Your declared cash and card, and the shortage or excess once each day is locked.</p>
      </div>
      <Suspense fallback={<OwnHistorySkeleton />}>
        <History searchParams={searchParams} />
      </Suspense>
    </StaffCashShell>
  );
}

async function History({ searchParams }: Pick<PageProps<"/staff/cash/history">, "searchParams">) {
  const session = await requireStaff();
  if (!hasOwnCash(session, await getCashHome(session))) redirect("/staff");
  return <OwnHistory session={session} path="/staff/cash/history" params={await searchParams} />;
}
