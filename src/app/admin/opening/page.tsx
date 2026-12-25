import type { Metadata } from "next";
import { Suspense } from "react";
import { OpeningScreen } from "@/components/opening-screen";
import { PageHeader } from "@/components/page-header";
import { TableSkeleton } from "@/components/skeletons";
import { requireAdmin } from "@/lib/auth/dal";

export const metadata: Metadata = { title: "Physical opening" };

export default function AdminOpeningPage({ searchParams }: PageProps<"/admin/opening">) {
  return (
    <>
      <PageHeader title="Physical Opening" />
      <Suspense fallback={<TableSkeleton rows={8} columns={2} />}>
        <Openings searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function Openings({ searchParams }: Pick<PageProps<"/admin/opening">, "searchParams">) {
  await requireAdmin();
  return <OpeningScreen searchParams={await searchParams} basePath="/admin/opening" />;
}
