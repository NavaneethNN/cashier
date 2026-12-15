import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { CircleAlert, Download, FileSpreadsheet } from "lucide-react";
import { DateInput, FilterForm } from "@/components/filters";
import { PageHeader } from "@/components/page-header";
import { buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { requireAdmin } from "@/lib/auth/dal";
import { formatRupees } from "@/lib/cash";
import { type CashBoardData, getCashBoard, getCashLockApproval } from "@/lib/data/cash";
import { getDayHandovers } from "@/lib/data/change-cash";
import { formatDateLong, formatDateTime, getBusinessDate } from "@/lib/dates";
import { parseDate, toQuery } from "@/lib/search-params";
import { mustDeclare } from "@/lib/vista-cash";
import { CashBoard } from "./cash-board";
import { ChangeCashPanel } from "./change-cash-panel";
import { VistaCashUpload } from "./vista-cash-upload";

export const metadata: Metadata = { title: "Cash & card" };

export default function AdminCashPage({ searchParams }: PageProps<"/admin/cash">) {
  return (
    <>
      <PageHeader title="Cash & card" description="Staff declarations reconciled with Vista's Cashier Shift Summary." />
      <Suspense fallback={<Skeleton className="h-96 rounded-2xl" />}>
        <Cash searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function Cash({ searchParams }: Pick<PageProps<"/admin/cash">, "searchParams">) {
  await requireAdmin();
  const today = getBusinessDate();
  const params = await searchParams;
  const date = parseDate(params.date, today);
  const everyone = params.everyone === "1";
  const future = date > today;
  const [board, approval, handovers] = await Promise.all([
    future ? null : getCashBoard(date, { everyone }),
    getCashLockApproval(),
    future ? [] : getDayHandovers(date),
  ]);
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
        {!future && (
          <a
            href={`/api/admin/cash/export${toQuery({ date })}`}
            className={buttonVariants({ size: "lg", variant: "outline" })}
            data-testid="cash-export"
          >
            <Download /> Download Excel
          </a>
        )}
      </div>
      <h2 className="text-lg font-semibold">{formatDateLong(date)}</h2>
      {future || !board ? (
        <p className="rounded-2xl border border-dashed p-8 text-center text-muted-foreground">This date is in the future.</p>
      ) : (
        <>
          <ReportPanel date={date} board={board} everyone={everyone} />
          <ChangeCashPanel handovers={handovers} />
          <CashBoard
            key={`${date}:${board.report?.uploadedAt.toISOString() ?? ""}`}
            date={date}
            hasReport={board.report !== null}
            rows={board.rows.map((r) => ({
              ...r,
              changeTo: handovers.find((h) => h.declarationId === r.declaration?.id && h.status !== "REJECTED")?.to.fullName ?? null,
            }))}
            approval={approval.enabled}
          />
        </>
      )}
    </>
  );
}

/** The day's Vista report: what it says and who must declare, or a prompt to upload it. */
function ReportPanel({ date, board, everyone }: { date: string; board: CashBoardData; everyone: boolean }) {
  const { report, unmatched } = board;
  if (!report)
    return (
      <section
        className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-dashed border-primary/40 bg-primary/5 p-4"
        data-testid="vista-report-missing"
      >
        <div className="flex min-w-0 flex-1 basis-80 items-start gap-3">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <FileSpreadsheet className="size-5" />
          </span>
          <div className="min-w-0">
            <p className="font-medium">Vista shift summary not uploaded yet</p>
            <p className="text-sm text-muted-foreground">
              Upload it to see who must declare: only the staff who took cash or card in Vista. Until then this list shows{" "}
              {everyone ? "everyone on duty" : "the staff who have declared"}.{" "}
              <Link
                href={`/admin/cash${toQuery({ date, everyone: everyone ? undefined : "1" })}`}
                className="font-medium text-primary hover:underline"
                data-testid="cash-everyone"
              >
                {everyone ? "Show declared only" : "Show everyone on duty"}
              </Link>
            </p>
          </div>
        </div>
        <VistaCashUpload key={date} date={date} />
      </section>
    );

  const must = mustDeclare(report.lines).size;
  return (
    <section className="space-y-3 rounded-2xl border bg-card p-4 shadow-xs" data-testid="vista-report">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex min-w-0 flex-1 basis-80 items-start gap-3">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-success/10 text-success">
            <FileSpreadsheet className="size-5" />
          </span>
          <div className="min-w-0">
            <p className="font-medium">
              Vista shift summary · <span className="tabular-nums">{must}</span> {must === 1 ? "person" : "people"} took cash or card
            </p>
            <p className="truncate text-sm text-muted-foreground" title={report.fileName}>
              {report.period} · {report.fileName} · saved {formatDateTime(report.uploadedAt)}
              {report.uploadedBy ? ` by ${report.uploadedBy}` : ""}
            </p>
          </div>
        </div>
        <VistaCashUpload key={date} date={date} replace />
      </div>
      {unmatched.length > 0 && (
        <div className="flex items-start gap-2 rounded-xl border border-warning/40 bg-warning/10 p-3 text-sm" data-testid="vista-unmatched">
          <CircleAlert className="mt-0.5 size-4 shrink-0 text-warning" />
          <div>
            <p className="font-medium">
              {unmatched.length === 1 ? "1 Vista user has" : `${unmatched.length} Vista users have`} no staff account with that Staff ID
            </p>
            <ul className="mt-0.5 text-muted-foreground">
              {unmatched.map((l) => (
                <li key={l.vistaId} className="tabular-nums">
                  {l.vistaName} ({l.vistaId}) · cash {formatRupees(l.cash)} · card {formatRupees(l.card)}
                </li>
              ))}
            </ul>
            <p className="mt-1 text-muted-foreground">
              Set the Vista user number as their Staff ID in{" "}
              <Link href="/admin/staff" className="font-medium text-primary hover:underline">
                Staff
              </Link>
              , then upload the report again.
            </p>
          </div>
        </div>
      )}
    </section>
  );
}
