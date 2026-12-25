import type { Metadata } from "next";
import { Suspense } from "react";
import { PageHeader } from "@/components/page-header";
import { TableSkeleton } from "@/components/skeletons";
import { requireStore } from "@/lib/auth/dal";
import { ClosingScreen } from "@/app/admin/closing/closing-screen";

export const metadata: Metadata = { title: "Stock closing" };

export default function StoreClosingPage({ searchParams }: PageProps<"/store/closing">) {
  return (
    <>
      <PageHeader title="Stock Closing" />
      <Suspense fallback={<TableSkeleton rows={10} columns={6} />}>
        <Closing searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function Closing({ searchParams }: Pick<PageProps<"/store/closing">, "searchParams">) {
  await requireStore();
  return <ClosingScreen searchParams={await searchParams} basePath="/store/closing" viewer="store" openingHref="/store" />;
}
