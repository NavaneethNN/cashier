import type { Metadata } from "next";
import { Suspense } from "react";
import { CategoryManager } from "@/components/category-manager";
import { PageHeader } from "@/components/page-header";
import { PermitProvider } from "@/components/permit";
import { TableSkeleton } from "@/components/skeletons";
import { requirePermission } from "@/lib/auth/dal";
import { getCategoryBoard } from "@/lib/data/catalog";

export const metadata: Metadata = { title: "Product categories" };

/** The product categories of the Stock Closing Sheet, for people with Stock Closing but not Products (there it is a tab). */
export default function CategoriesPage() {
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
  const session = await requirePermission("closing");
  return (
    <PermitProvider access={session.access} area="closing">
      <CategoryManager board={await getCategoryBoard()} />
    </PermitProvider>
  );
}
