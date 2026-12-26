import type { Metadata } from "next";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { Skeleton } from "@/components/ui/skeleton";
import { requireStockCounter } from "@/lib/auth/dal";
import { getCountableProducts } from "@/lib/data/products";
import { getCountOrder, getStockSections } from "@/lib/data/sections";
import { getBusinessDate } from "@/lib/dates";
import { PracticeSession } from "./practice-session";

export const metadata: Metadata = { title: "Practice count" };

/**
 * Practice counting for any staff member, on any active section, whether or not they are
 * allocated to it. It works like the real count but is kept only on the phone: nothing is
 * saved to the stock records or shown to the admin.
 */
export default function PracticePage({
  params,
}: PageProps<"/staff/practice/[section]">) {
  return (
    <Suspense fallback={<PracticeSkeleton />}>
      <Practice params={params} />
    </Suspense>
  );
}

async function Practice({
  params,
}: Pick<PageProps<"/staff/practice/[section]">, "params">) {
  const session = await requireStockCounter();
  const { section: slug } = await params;
  const section = (await getStockSections()).find(
    (s) => s.slug === slug && s.isActive,
  );
  if (!section) redirect("/staff/practice");
  const [products, countOrder] = await Promise.all([
    getCountableProducts(section.id),
    getCountOrder(section.id),
  ]);
  return (
    <PracticeSession
      key={`${session.userId}:${section.id}`}
      userId={session.userId}
      me={session.fullName}
      section={{ id: section.id, slug: section.slug, name: section.name }}
      businessDate={getBusinessDate()}
      countOrder={countOrder}
      products={products.map((p) => ({
        productId: p.productId,
        productName: p.productName,
        unit: p.unit,
      }))}
    />
  );
}

function PracticeSkeleton() {
  return (
    <div className="mx-auto w-full max-w-3xl space-y-4 px-4 py-5">
      <Skeleton className="h-10 w-40" />
      <Skeleton className="h-40 w-full rounded-2xl" />
      {Array.from({ length: 6 }, (_, i) => (
        <Skeleton key={i} className="h-16 w-full rounded-xl" />
      ))}
    </div>
  );
}
