import type { Metadata } from "next";
import { Suspense } from "react";
import { CategoryManager } from "@/components/category-manager";
import { PageHeader } from "@/components/page-header";
import { TableSkeleton } from "@/components/skeletons";
import { requireStore } from "@/lib/auth/dal";
import { getCategoryBoard } from "@/lib/data/catalog";

export const metadata: Metadata = { title: "Product categories" };

/** The store person's Categories page: the product categories of the Stock Closing Sheet (the admin's is under Products). */
export default function StoreCategoriesPage() {
  return (
    <>
      <PageHeader title="Product categories" />
      <Suspense fallback={<TableSkeleton rows={8} columns={2} />}>
        <Categories />
      </Suspense>
    </>
  );
}

async function Categories() {
  await requireStore();
  return <CategoryManager board={await getCategoryBoard()} />;
}
