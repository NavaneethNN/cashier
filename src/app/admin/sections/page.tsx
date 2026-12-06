import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { requireAdmin } from "@/lib/auth/dal";
import { getAccounts } from "@/lib/data/accounts";
import { getCountableCounts } from "@/lib/data/products";
import { getSections } from "@/lib/data/sections";
import { SectionEditButton } from "./section-edit";

export const metadata: Metadata = { title: "Section management" };

export default function SectionsPage() {
  return (
    <>
      <PageHeader
        title="Section Management"
        description="The four counting sections, their shared accounts and product counts."
      />
      <Suspense fallback={<Skeleton className="h-80 rounded-2xl" />}>
        <Sections />
      </Suspense>
    </>
  );
}

async function Sections() {
  await requireAdmin();
  const [sections, counts, accounts] = await Promise.all([getSections(), getCountableCounts(), getAccounts()]);
  return (
    <div className="overflow-x-auto rounded-2xl border bg-card">
      <table className="w-full min-w-[720px] text-sm">
        <thead className="text-xs text-muted-foreground">
          <tr className="border-b">
            <th className="px-4 py-2.5 text-left font-medium">Section</th>
            <th className="px-4 py-2.5 text-left font-medium">Dashboard URL</th>
            <th className="px-4 py-2.5 text-left font-medium">Status</th>
            <th className="px-4 py-2.5 text-right font-medium">Active products</th>
            <th className="px-4 py-2.5 text-left font-medium">Shared login</th>
            <th className="px-4 py-2.5" />
          </tr>
        </thead>
        <tbody className="divide-y">
          {sections.map((s) => {
            const account = accounts.find((a) => a.sectionId === s.id);
            return (
              <tr key={s.id}>
                <td className="px-4 py-3 font-medium">{s.name}</td>
                <td className="px-4 py-3 font-mono text-xs text-muted-foreground">/staff/{s.slug}</td>
                <td className="px-4 py-3">
                  <Badge variant={s.isActive ? "secondary" : "destructive"}>{s.isActive ? "Active" : "Inactive"}</Badge>
                </td>
                <td className="px-4 py-3 text-right tabular-nums">
                  <Link href={`/admin/products?tab=${s.slug}`} className="text-primary hover:underline">
                    {counts.get(s.id) ?? 0}
                  </Link>
                </td>
                <td className="px-4 py-3">
                  {account ? (
                    <span>
                      <span className="font-mono">{account.username}</span>
                      {!account.isActive && <span className="ml-2 text-xs text-destructive">disabled</span>}
                    </span>
                  ) : (
                    <span className="text-xs text-warning">No account</span>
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
      <p className="border-t px-4 py-3 text-xs text-muted-foreground">
        Deactivating a section signs out and blocks its shared account. Its history stays available in reports. Manage
        passwords in <Link href="/admin/settings" className="text-primary hover:underline">Account Settings</Link>.
      </p>
    </div>
  );
}
