import type { Metadata } from "next";
import { Suspense } from "react";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@kg/ui/badge";
import { TableSkeleton } from "@/components/skeletons";
import { AreaLink, EditOnly, PermitProvider } from "@/components/permit";
import { requirePermission } from "@/lib/auth/dal";
import { getCountableCounts } from "@/lib/data/products";
import { getSections } from "@/lib/data/sections";
import { SectionEditButton } from "./section-edit";

export const metadata: Metadata = { title: "Section management" };

export default function SectionsPage() {
  return (
    <>
      <PageHeader title="Section Management" />
      <Suspense fallback={<TableSkeleton rows={5} columns={4} />}>
        <Sections />
      </Suspense>
    </>
  );
}

async function Sections() {
  const session = await requirePermission("sections");
  const [sections, counts] = await Promise.all([getSections(), getCountableCounts()]);
  return (
    <PermitProvider access={session.access} area="sections">
      <div className="overflow-x-auto rounded-2xl border bg-card">
        <table className="w-full min-w-[720px] text-sm">
          <thead className="text-xs text-muted-foreground">
            <tr className="border-b">
              <th className="px-4 py-2.5 text-left font-medium">Section</th>
              <th className="px-4 py-2.5 text-left font-medium">Counts stock</th>
              <th className="px-4 py-2.5 text-left font-medium">Declares cash</th>
              <th className="px-4 py-2.5 text-left font-medium">Status</th>
              <th className="px-4 py-2.5 text-right font-medium">Active products</th>
              <th className="px-4 py-2.5" />
            </tr>
          </thead>
          <tbody className="divide-y">
            {sections.map((s) => {
              const stock = s.countsStock;
              return (
                <tr key={s.id} data-testid={`section-row-${s.slug}`}>
                  <td className="px-4 py-3 font-medium">{s.name}</td>
                  <td className="px-4 py-3" data-testid={`section-stock-${s.slug}`}>
                    {stock ? "Yes" : <span className="text-muted-foreground">No</span>}
                  </td>
                  <td className="px-4 py-3" data-testid={`section-cash-${s.slug}`}>
                    {s.declaresCash ? "Yes" : <span className="text-muted-foreground">No</span>}
                  </td>
                  <td className="px-4 py-3">
                    <Badge variant={s.isActive ? "secondary" : "destructive"}>{s.isActive ? "Active" : "Inactive"}</Badge>
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums">
                    {stock ? (
                      <AreaLink area="products" href={`/admin/products?tab=${s.slug}`} className="text-primary hover:underline">
                        {counts.get(s.id) ?? 0}
                      </AreaLink>
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <EditOnly>
                      <SectionEditButton section={s} />
                    </EditOnly>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-muted-foreground">
        People do a task only when both their role and the section they are rostered in that day allow it. Someone in a section that does not declare cash is
        still asked to if Vista shows them billing that day.
      </p>
    </PermitProvider>
  );
}
