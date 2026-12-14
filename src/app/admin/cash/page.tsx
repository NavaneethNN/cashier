import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Download } from "lucide-react";
import { DateInput, FilterForm } from "@/components/filters";
import { PageHeader } from "@/components/page-header";
import { buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { requireAdmin } from "@/lib/auth/dal";
import { getCashLockApproval, getDayCash } from "@/lib/data/cash";
import { getDayHandovers } from "@/lib/data/change-cash";
import { formatDateLong, getBusinessDate } from "@/lib/dates";
import { parseDate, toQuery } from "@/lib/search-params";
import { CashBoard } from "./cash-board";
import { ChangeCashPanel } from "./change-cash-panel";
import { VistaCashUpload } from "./vista-cash-upload";

export const metadata: Metadata = { title: "Cash & card" };

export default function AdminCashPage({ searchParams }: PageProps<"/admin/cash">) {
  return (
    <>
      <PageHeader
        title="Cash & card"
      />
      <Suspense fallback={<Skeleton className="h-96 rounded-2xl" />}>
        <Cash searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function Cash({ searchParams }: Pick<PageProps<"/admin/cash">, "searchParams">) {
  await requireAdmin();
  const today = getBusinessDate();
  const date = parseDate((await searchParams).date, today);
  const future = date > today;
  const [rows, approval, handovers] = await Promise.all([future ? [] : getDayCash(date), getCashLockApproval(), future ? [] : getDayHandovers(date)]);
  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <FilterForm>
          <DateInput name="date" label="Business date" value={date} />
          {date !== today && (
            <Link href="/admin/cash" className={buttonVariants({ variant: "ghost", size: "lg" })}>
              Today
            </Link>
          )}
        </FilterForm>
        <div className="flex flex-wrap items-start gap-2">
          {!future && <VistaCashUpload key={date} date={date} />}
          <a
            href={`/api/admin/cash/export${toQuery({ date })}`}
            className={buttonVariants({ size: "lg", variant: "outline" })}
            data-testid="cash-export"
          >
            <Download /> Download Excel
          </a>
        </div>
      </div>
      <h2 className="text-lg font-semibold">{formatDateLong(date)}</h2>
      {future ? (
        <p className="rounded-2xl border border-dashed p-8 text-center text-muted-foreground">This date is in the future.</p>
      ) : (
        <>
          <ChangeCashPanel handovers={handovers} />
          <CashBoard
            key={date}
            date={date}
            rows={rows.map((r) => ({
              ...r,
              changeTo: handovers.find((h) => h.declarationId === r.declaration?.id && h.status !== "REJECTED")?.to.fullName ?? null,
              changePending: handovers.some((h) => h.declarationId === r.declaration?.id && h.status === "PENDING"),
            }))}
            approval={approval.enabled}
          />
        </>
      )}
    </>
  );
}
