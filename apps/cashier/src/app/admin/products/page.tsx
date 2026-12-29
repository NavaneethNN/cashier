import type { Metadata } from "next";
import { Suspense } from "react";
import { PageHeader } from "@/components/page-header";
import { TableSkeleton } from "@/components/skeletons";
import { PermitProvider } from "@/components/permit";
import { requirePermission } from "@/lib/auth/dal";
import { getAllAssignments, getAllProducts, getUnits } from "@/lib/data/products";
import { getStockSections } from "@/lib/data/sections";
import { getCategoryBoard } from "@/lib/data/catalog";
import { can } from "@/lib/permissions";
import { one } from "@/lib/search-params";
import { ProductManager } from "./product-manager";

export const metadata: Metadata = { title: "Product management" };

export default function ProductsPage({ searchParams }: PageProps<"/admin/products">) {
  return (
    <>
      <PageHeader title="Product Management" />
      <Suspense fallback={<TableSkeleton rows={9} />}>
        <Products searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function Products({ searchParams }: Pick<PageProps<"/admin/products">, "searchParams">) {
  const session = await requirePermission("products");
  const [sections, products, assignments, units, board, sp] = await Promise.all([
    getStockSections(),
    getAllProducts(),
    getAllAssignments(),
    getUnits(),
    getCategoryBoard(),
    searchParams,
  ]);
  const categoryOf = new Map(board.categories.flatMap((c) => c.products.map((p) => [p.id, c.name] as const)));
  const tab = one(sp.tab);
  return (
    <PermitProvider access={session.access} area="products">
      <ProductManager
        sections={sections}
        products={products.map((p) => ({ ...p, createdAt: p.createdAt.toISOString(), category: categoryOf.get(p.id) ?? null }))}
        board={board}
        assignments={assignments}
        units={units}
        initialTab={
          tab === "all" || (tab === "categories" && can(session.access, "closing")) || sections.some((s) => s.slug === tab)
            ? tab!
            : (sections[0]?.slug ?? "all")
        }
        categories={can(session.access, "closing") ? (can(session.access, "closing", "EDIT") ? "edit" : "read") : "none"}
      />
    </PermitProvider>
  );
}
