import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { DateInput, FilterForm, SectionSelect } from "@/components/filters";
import { PageHeader } from "@/components/page-header";
import { Input } from "@kg/ui/input";
import { Label } from "@kg/ui/label";
import { TableSkeleton } from "@/components/skeletons";
import { requirePermission } from "@/lib/auth/dal";
import { can } from "@/lib/permissions";
import { getStockSections } from "@/lib/data/sections";
import { getStaffActivity } from "@/lib/data/stock";
import { addDays, formatDate, formatDateTime } from "@kg/core/dates";
import { one, parseRange } from "@/lib/search-params";

export const metadata: Metadata = { title: "Staff activity" };

export default function ActivityPage({ searchParams }: PageProps<"/admin/activity">) {
  return (
    <>
      <PageHeader title="Staff Activity" />
      <Suspense fallback={<TableSkeleton rows={8} />}>
        <Activity searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function Activity({ searchParams }: Pick<PageProps<"/admin/activity">, "searchParams">) {
  const session = await requirePermission("activity");
  const sp = await searchParams;
  // Default to the last 7 days.
  const today = parseRange({}).to;
  const range = parseRange(sp.from || sp.to ? sp : { from: addDays(today, -6), to: today });
  const sections = await getStockSections();
  const section = sections.find((s) => s.slug === one(sp.section));
  const name = (one(sp.name) ?? "").trim().slice(0, 80);
  const feed = await getStaffActivity(range.from, range.to, { sectionId: section?.id, staffName: name || undefined });

  const tally = new Map<string, number>();
  for (const row of feed) tally.set(row.staffName, (tally.get(row.staffName) ?? 0) + 1);
  const top = [...tally.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8);

  return (
    <>
      <FilterForm>
        <DateInput name="from" label="From" value={range.from} />
        <DateInput name="to" label="To" value={range.to} />
        <SectionSelect sections={sections} value={section?.slug} />
        <div className="grid gap-1.5">
          <Label htmlFor="f-name" className="text-xs text-muted-foreground">
            Staff name
          </Label>
          <Input id="f-name" name="name" defaultValue={name} placeholder="Any" className="h-9 w-40" maxLength={80} />
        </div>
      </FilterForm>

      {top.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {top.map(([staff, n]) => (
            <span key={staff} className="rounded-full border bg-card px-3 py-1 text-xs">
              {staff}{" "}
              <span className="text-muted-foreground">
                · {n} count{n === 1 ? "" : "s"}
              </span>
            </span>
          ))}
        </div>
      )}

      <div className="overflow-x-auto rounded-2xl border bg-card">
        <table className="w-full min-w-[640px] text-sm">
          <thead className="text-xs text-muted-foreground">
            <tr className="border-b">
              <th className="px-4 py-2.5 text-left font-medium">Submitted at</th>
              <th className="px-4 py-2.5 text-left font-medium">Staff name</th>
              <th className="px-4 py-2.5 text-left font-medium">Count</th>
              <th className="px-4 py-2.5 text-left font-medium">Section</th>
              <th className="px-4 py-2.5 text-left font-medium">Business date</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {feed.map((row) => (
              <tr key={`${row.entryId}-${row.kind}`}>
                <td className="px-4 py-2.5 tabular-nums">{formatDateTime(row.submittedAt)}</td>
                <td className="px-4 py-2.5 font-medium">{row.staffName}</td>
                <td className="px-4 py-2.5">
                  {row.kind} <span className="text-muted-foreground">· {row.shift === "MORNING" ? "Morning" : "Evening"} shift</span>
                </td>
                <td className="px-4 py-2.5">{row.sectionName}</td>
                <td className="px-4 py-2.5">
                  {can(session.access, "closing") ? (
                    <Link href={`/admin/closing/counts/${row.entryId}`} className="text-primary hover:underline">
                      {formatDate(row.businessDate)}
                    </Link>
                  ) : (
                    formatDate(row.businessDate)
                  )}
                </td>
              </tr>
            ))}
            {feed.length === 0 && (
              <tr>
                <td colSpan={5} className="p-8 text-center text-muted-foreground">
                  No submissions in this period.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </>
  );
}
