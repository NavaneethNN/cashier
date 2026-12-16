import type { Metadata } from "next";
import { Suspense } from "react";
import { PageHeader } from "@/components/page-header";
import { TableSkeleton } from "@/components/skeletons";
import { requireAdmin } from "@/lib/auth/dal";
import { getAllAssignments, getAllProducts, getUnits } from "@/lib/data/products";
import { getStockSections } from "@/lib/data/sections";
import { one } from "@/lib/search-params";
import { ProductManager } from "./product-manager";

export const metadata: Metadata = { title: "Product management" };

export default function ProductsPage({ searchParams }: PageProps<"/admin/products">) {
  return (
    <>
      <PageHeader
        title="Product Management"
      />
      <Suspense fallback={<TableSkeleton rows={9} />}>
        <Products searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function Products({ searchParams }: Pick<PageProps<"/admin/products">, "searchParams">) {
  await requireAdmin();
  const [sections, products, assignments, units, sp] = await Promise.all([
    getStockSections(),
    getAllProducts(),
    getAllAssignments(),
    getUnits(),
    searchParams,
  ]);
  const tab = one(sp.tab);
  return (
    <ProductManager
      sections={sections}
      products={products.map((p) => ({ ...p, createdAt: p.createdAt.toISOString() }))}
      assignments={assignments}
      units={units}
      initialTab={tab === "all" || sections.some((s) => s.slug === tab) ? tab! : (sections[0]?.slug ?? "all")}
    />
  );
}
