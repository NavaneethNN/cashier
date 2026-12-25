import type { Metadata } from "next";
import { Suspense } from "react";
import { OpeningScreen } from "@/components/opening-screen";
import { PageHeader } from "@/components/page-header";
import { TableSkeleton } from "@/components/skeletons";
import { requireStore } from "@/lib/auth/dal";

export const metadata: Metadata = { title: "Physical opening" };

export default function StoreHomePage({ searchParams }: PageProps<"/store">) {
  return (
    <>
      <PageHeader title="Physical opening" />
      <Suspense fallback={<TableSkeleton rows={8} columns={2} />}>
        <Openings searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function Openings({ searchParams }: Pick<PageProps<"/store">, "searchParams">) {
  await requireStore();
  return <OpeningScreen searchParams={await searchParams} basePath="/store" />;
}
