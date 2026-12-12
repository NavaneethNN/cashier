import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { AuditList, auditLabel } from "@/components/audit-list";
import { DateInput, FilterForm } from "@/components/filters";
import { PageHeader } from "@/components/page-header";
import { buttonVariants } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Skeleton } from "@/components/ui/skeleton";
import { AUDIT_ACTIONS, AUDIT_ENTITIES } from "@/lib/audit";
import { requireAdmin } from "@/lib/auth/dal";
import { AUDIT_PAGE_SIZE, getAuditLogs } from "@/lib/data/audit";
import { getTestMode } from "@/lib/data/mode";
import { addDays } from "@/lib/dates";
import { one, parseRange, toQuery } from "@/lib/search-params";

export const metadata: Metadata = { title: "Audit logs" };

const ENTITY_LABEL: Record<string, string> = {
  user: "Accounts",
  product: "Products",
  section: "Sections",
  section_products: "Section assignments",
  stock_entry: "Stock counts",
  stock_movement: "Receipt & Rejection",
  allocation: "Duty allocation",
  shift: "Daily roster",
  work_shift: "Shifts",
  settings: "Test mode",
  cash_declaration: "Cash & card",
  closing_sheet: "Stock closing",
};

export default function AuditPage({ searchParams }: PageProps<"/admin/audit">) {
  return (
    <>
      <PageHeader title="Audit Logs" description="Every important change, who made it and when." />
      <Suspense fallback={<Skeleton className="h-[420px] rounded-2xl" />}>
        <Audit searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function Audit({ searchParams }: Pick<PageProps<"/admin/audit">, "searchParams">) {
  await requireAdmin();
  const sp = await searchParams;
  const today = parseRange({}).to;
  const range = parseRange(sp.from || sp.to ? sp : { from: addDays(today, -29), to: today });
  const action = (AUDIT_ACTIONS as readonly string[]).includes(one(sp.action) ?? "") ? one(sp.action) : undefined;
  const entityType = (AUDIT_ENTITIES as readonly string[]).includes(one(sp.entity) ?? "") ? one(sp.entity) : undefined;
  const page = Math.max(1, Math.min(10_000, Number.parseInt(one(sp.page) ?? "1", 10) || 1));
  const log = one(sp.log) === "test" ? "test" : "real";
  const [{ rows, total }, mode] = await Promise.all([getAuditLogs({ ...range, action, entityType, page, log }), getTestMode()]);
  const pages = Math.max(1, Math.ceil(total / AUDIT_PAGE_SIZE));
  const link = (p: number) => `/admin/audit${toQuery({ from: range.from, to: range.to, action, entity: entityType, page: p, log: log === "test" ? "test" : undefined })}`;
  const logLink = (l: "real" | "test") => `/admin/audit${toQuery({ from: range.from, to: range.to, log: l === "test" ? "test" : undefined })}`;

  return (
    <>
      <nav className="flex flex-wrap items-center gap-2 text-sm" aria-label="Which log" data-testid="audit-log-switch">
        {(["real", "test"] as const).map((l) => (
          <Link
            key={l}
            href={logLink(l)}
            aria-current={log === l ? "page" : undefined}
            className={buttonVariants({ variant: log === l ? "default" : "outline", size: "sm" })}
          >
            {l === "real" ? "Real log" : "Test mode log"}
          </Link>
        ))}
        <span className="text-xs text-muted-foreground">
          {log === "test"
            ? "Counts, receipts, Vista and cash entered in test mode."
            : mode.enabled
              ? "Test mode is on: counts and cash entered now are in the test mode log."
              : "Everything real, including test mode being turned on and off."}
        </span>
      </nav>
      <FilterForm>
        {log === "test" && <input type="hidden" name="log" value="test" />}
        <DateInput name="from" label="From" value={range.from} />
        <DateInput name="to" label="To" value={range.to} />
        <div className="grid gap-1.5">
          <Label htmlFor="f-entity" className="text-xs text-muted-foreground">
            Area
          </Label>
          <NativeSelect id="f-entity" name="entity" defaultValue={entityType ?? ""} className="w-44">
            <option value="">All areas</option>
            {AUDIT_ENTITIES.map((e) => (
              <option key={e} value={e}>
                {ENTITY_LABEL[e]}
              </option>
            ))}
          </NativeSelect>
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="f-action" className="text-xs text-muted-foreground">
            Action
          </Label>
          <NativeSelect id="f-action" name="action" defaultValue={action ?? ""} className="w-52">
            <option value="">All actions</option>
            {AUDIT_ACTIONS.map((a) => (
              <option key={a} value={a}>
                {auditLabel(a)}
              </option>
            ))}
          </NativeSelect>
        </div>
      </FilterForm>

      <p className="text-sm text-muted-foreground">
        {total} entr{total === 1 ? "y" : "ies"}
      </p>
      <AuditList rows={rows} empty="No audit entries for these filters." />

      {pages > 1 && (
        <nav className="flex items-center justify-between" aria-label="Pagination">
          <Link
            href={link(page - 1)}
            aria-disabled={page <= 1}
            className={buttonVariants({ variant: "outline", className: page <= 1 ? "pointer-events-none opacity-50" : "" })}
          >
            <ChevronLeft /> Newer
          </Link>
          <span className="text-sm text-muted-foreground">
            Page {page} of {pages}
          </span>
          <Link
            href={link(page + 1)}
            aria-disabled={page >= pages}
            className={buttonVariants({ variant: "outline", className: page >= pages ? "pointer-events-none opacity-50" : "" })}
          >
            Older <ChevronRight />
          </Link>
        </nav>
      )}
    </>
  );
}
