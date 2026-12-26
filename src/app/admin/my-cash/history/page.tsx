import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ChevronLeft } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { OwnHistory, OwnHistorySkeleton } from "@/app/staff/cash/own-history";
import { requireOwnCash } from "../own-cash";

export const metadata: Metadata = { title: "My cash history" };

export default function MyCashHistoryPage({ searchParams }: PageProps<"/admin/my-cash/history">) {
  return (
    <>
      <PageHeader
        title="My cash history"
        description="Your declared cash and card, and the shortage or excess once each day is locked."
      />
      <div className="mx-auto w-full max-w-3xl space-y-5">
        <Suspense fallback={<OwnHistorySkeleton />}>
          <History searchParams={searchParams} />
        </Suspense>
      </div>
    </>
  );
}

async function History({ searchParams }: Pick<PageProps<"/admin/my-cash/history">, "searchParams">) {
  const session = await requireOwnCash();
  return (
    <>
      {/* Inside the check, so only people who declare cash see the link. */}
      <Link href="/admin/my-cash" className="inline-flex w-fit items-center gap-1 text-sm font-medium text-primary hover:underline">
        <ChevronLeft className="size-4" /> My cash
      </Link>
      <OwnHistory session={session} path="/admin/my-cash/history" params={await searchParams} />
    </>
  );
}
