import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { TableSkeleton } from "@/components/skeletons";
import { requireAdmin } from "@/lib/auth/dal";
import { countsStock } from "@/lib/constants";
import { getCountableCounts } from "@/lib/data/products";
import { getSections } from "@/lib/data/sections";
import { SectionEditButton } from "./section-edit";

export const metadata: Metadata = { title: "Section management" };

export default function SectionsPage() {
  return (
    <>
      <PageHeader
        title="Section Management"
      />
      <Suspense fallback={<TableSkeleton rows={5} columns={4} />}>
        <Sections />
      </Suspense>
    </>
  );
}

async function Sections() {
  await requireAdmin();
  const [sections, counts] = await Promise.all([getSections(), getCountableCounts()]);
  return (
    <div className="overflow-x-auto rounded-2xl border bg-card">
      <table className="w-full min-w-[720px] text-sm">
        <thead className="text-xs text-muted-foreground">
          <tr className="border-b">
            <th className="px-4 py-2.5 text-left font-medium">Section</th>
            <th className="px-4 py-2.5 text-left font-medium">Dashboard URL</th>
            <th className="px-4 py-2.5 text-left font-medium">Status</th>
            <th className="px-4 py-2.5 text-right font-medium">Active products</th>
            <th className="px-4 py-2.5" />
          </tr>
        </thead>
        <tbody className="divide-y">
          {sections.map((s) => {
            const stock = countsStock(s.slug);
            return (
              <tr key={s.id} data-testid={`section-row-${s.slug}`}>
                <td className="px-4 py-3 font-medium">
                  {s.name}
                  {!stock && <span className="block text-xs font-normal text-muted-foreground">Cash declaration only · no stock counting</span>}
                </td>
                <td className="px-4 py-3 font-mono text-xs text-muted-foreground">{stock ? `/staff/${s.slug}` : "/staff/cash"}</td>
                <td className="px-4 py-3">
                  <Badge variant={s.isActive ? "secondary" : "destructive"}>{s.isActive ? "Active" : "Inactive"}</Badge>
                </td>
                <td className="px-4 py-3 text-right tabular-nums">
                  {stock ? (
                    <Link href={`/admin/products?tab=${s.slug}`} className="text-primary hover:underline">
                      {counts.get(s.id) ?? 0}
                    </Link>
                  ) : (
                    <span className="text-muted-foreground">—</span>
                  )}
                </td>
                <td className="px-4 py-3 text-right">
                  <SectionEditButton section={s} />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
