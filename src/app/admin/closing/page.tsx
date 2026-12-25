import type { Metadata } from "next";
import { Suspense } from "react";
import { PageHeader } from "@/components/page-header";
import { TableSkeleton } from "@/components/skeletons";
import { requireAdmin } from "@/lib/auth/dal";
import { ClosingScreen } from "./closing-screen";

export const metadata: Metadata = { title: "Stock closing" };

export default function ClosingPage({ searchParams }: PageProps<"/admin/closing">) {
  return (
    <>
      <PageHeader title="Stock Closing" />
      <Suspense fallback={<TableSkeleton rows={10} columns={6} />}>
        <Closing searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function Closing({ searchParams }: Pick<PageProps<"/admin/closing">, "searchParams">) {
  await requireAdmin();
  return <ClosingScreen searchParams={await searchParams} basePath="/admin/closing" viewer="admin" openingHref="/admin/opening" />;
}
