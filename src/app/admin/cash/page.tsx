import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Download, FileSpreadsheet, History, TriangleAlert, Users } from "lucide-react";
import { DateInput, FilterForm } from "@/components/filters";
import { PageHeader } from "@/components/page-header";
import { buttonVariants } from "@/components/ui/button";
import { TableSkeleton } from "@/components/skeletons";
import { AreaLink, EditOnly, PermitProvider } from "@/components/permit";
import { requirePermission } from "@/lib/auth/dal";
import { type CashBoardData, getCashBoard, getCashLockApproval } from "@/lib/data/cash";
import { getDayHandovers } from "@/lib/data/change-cash";
import { formatDateLong, formatDateTime, getBusinessDate } from "@/lib/dates";
import { parseDate, toQuery } from "@/lib/search-params";
import { CashBoard } from "./cash-board";
import { ChangeCashPanel } from "./change-cash-panel";
import { VouchersPanel } from "./vouchers-panel";
import { VistaCashUpload } from "./vista-cash-upload";

export const metadata: Metadata = { title: "Cash & card" };

export default function AdminCashPage({ searchParams }: PageProps<"/admin/cash">) {
  return (
    <>
      <PageHeader title="Cash & card" description="Each person's declared cash and card against Vista, with shortages and excesses." />
      <Suspense fallback={<TableSkeleton rows={6} columns={6} />}>
        <Cash searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function Cash({ searchParams }: Pick<PageProps<"/admin/cash">, "searchParams">) {
  const session = await requirePermission("cash");
  const today = getBusinessDate();
  const params = await searchParams;
  const date = parseDate(params.date, today);
  const everyone = params.show === "all";
  const future = date > today;
  const empty: CashBoardData = { report: null, rows: [], unmatched: [] };
  const [board, approval, handovers] = await Promise.all([
    future ? empty : getCashBoard(date, { everyone }),
    getCashLockApproval(),
    future ? [] : getDayHandovers(date),
  ]);
  const { report, rows } = board;
  return (
    <PermitProvider access={session.access} area="cash">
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
          {!future && (
            <EditOnly>
              <VistaCashUpload key={date} date={date} />
            </EditOnly>
          )}
          <Link href="/admin/cash/history" className={buttonVariants({ size: "lg", variant: "outline" })} data-testid="cash-history-link">
            <History /> History
          </Link>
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
      {!future && <ReportBar date={date} board={board} everyone={everyone} />}
      {future ? (
        <p className="rounded-2xl border border-dashed p-8 text-center text-muted-foreground">This date is in the future.</p>
      ) : (
        <>
          <ChangeCashPanel handovers={handovers} viewerId={session.userId} />
          <VouchersPanel rows={rows.map((r) => ({ ...r, own: r.userId === session.userId }))} />
          <CashBoard
            key={date}
            date={date}
            rows={rows.map((r) => ({
              ...r,
              own: r.userId === session.userId,
              changeTo: handovers.find((h) => h.declarationId === r.declaration?.id && h.status !== "REJECTED")?.to.fullName ?? null,
              changePending: handovers.some((h) => h.declarationId === r.declaration?.id && h.status === "PENDING"),
              voucherPending: r.declaration?.vouchers.some((v) => v.status === "PENDING") ?? false,
            }))}
            approval={approval.enabled}
            report={report !== null}
          />
        </>
      )}
    </PermitProvider>
  );
}

/** Whose cash is listed: the people in the day's Vista report, or (before it is uploaded) whoever declared. */
function ReportBar({ date, board, everyone }: { date: string; board: CashBoardData; everyone: boolean }) {
  const { report, unmatched } = board;
  if (!report)
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-dashed bg-card px-4 py-3" data-testid="vista-report-none">
        <p className="flex items-start gap-2.5 text-sm">
          <FileSpreadsheet className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
          <span>
            <span className="font-medium">No Vista report for this date yet.</span>{" "}
            <span className="text-muted-foreground">
              Upload the Cashier Shift Summary: only the people in it who took cash or card will need to declare. Until then,{" "}
              {everyone ? "everyone on duty is listed." : "only people who have declared are listed."}
            </span>
          </span>
        </p>
        <Link
          href={`/admin/cash${toQuery({ date, show: everyone ? undefined : "all" })}`}
          className={buttonVariants({ variant: "ghost", size: "sm" })}
          data-testid="cash-show-all"
        >
          <Users /> {everyone ? "Show only declared" : "Show everyone on duty"}
        </Link>
      </div>
    );
  const people = report.lines.filter((l) => l.userId !== null).length;
  return (
    <div className="space-y-2" data-testid="vista-report">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-2xl border bg-card px-4 py-3 text-sm">
        <span className="flex items-center gap-2 font-medium">
          <FileSpreadsheet className="size-4 text-success" />
          Vista report uploaded
        </span>
        <span className="text-muted-foreground">
          {people} {people === 1 ? "person" : "people"} took cash or card, so only they declare.
        </span>
        <span className="text-xs text-muted-foreground sm:ml-auto">
          {report.period} · {report.uploadedBy ? `${report.uploadedBy}, ` : ""}
          {formatDateTime(report.uploadedAt)}
        </span>
      </div>
      {unmatched.length > 0 && (
        <p className="flex items-start gap-2 rounded-xl border border-destructive/30 bg-destructive/5 px-3 py-2.5 text-sm" data-testid="vista-unmatched">
          <TriangleAlert className="mt-0.5 size-4 shrink-0 text-destructive" />
          <span>
            <span className="font-medium text-destructive">In Vista, but no staff has this user number as Staff ID:</span>{" "}
            {unmatched.map((l) => `${l.vistaName} (${l.vistaId})`).join(", ")}.{" "}
            <AreaLink area="staff" href="/admin/staff" className="text-primary hover:underline">
              Set their Staff ID
            </AreaLink>{" "}
            and upload the report again.
          </span>
        </p>
      )}
    </div>
  );
}
