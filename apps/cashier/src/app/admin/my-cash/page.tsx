import type { Metadata } from "next";
import { Suspense } from "react";
import { PageHeader } from "@/components/page-header";
import { CashScreen, CashSkeleton } from "@/app/staff/cash/cash-screen";
import { requireOwnCash } from "./own-cash";

export const metadata: Metadata = { title: "My cash" };

/** The own cash closing of someone not on the roster: the same declaration as staff, with no stock counting, no roster shift and no change cash. */
export default function MyCashPage() {
  return (
    <>
      <PageHeader
        title="My cash"
        description="Declare your own cash and card at the end of your duty. Someone else with Cash & Card access checks it against Vista and locks it."
      />
      {/* Room for the form's Submit bar, which sits beside the sidebar on wide screens. */}
      <div className="mx-auto w-full max-w-3xl space-y-5 pb-36 lg:[&_[data-cash-bar]]:left-60">
        <Suspense fallback={<CashSkeleton />}>
          <MyCash />
        </Suspense>
      </div>
    </>
  );
}

async function MyCash() {
  const session = await requireOwnCash();
  return <CashScreen session={session} historyHref="/admin/my-cash/history" />;
}
