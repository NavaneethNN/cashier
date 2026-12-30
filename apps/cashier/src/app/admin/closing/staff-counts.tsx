import Link from "next/link";
import { ArrowRight, Download } from "lucide-react";
import { cn } from "cn";
import { StatusBadge } from "@/components/status-badge";
import { buttonVariants } from "@kg/ui/button";
import { Input } from "@kg/ui/input";
import { dayStatus } from "@/lib/constants";
import { type CountShift, SHIFT_LABEL } from "@/lib/count-shift";
import { getMovementsForDate, lastEntry, type Movement } from "@/lib/data/movements";
import { getStockSections } from "@/lib/data/sections";
import { getEntrySummaries, type EntrySummary } from "@/lib/data/stock";
import { addDays, formatTime } from "@kg/core/dates";
import { timeBeside } from "@/lib/closing-edits";
import { formatQuantity } from "@kg/core/quantity";
import { toQuery } from "@/lib/search-params";

/**
 * The Staff counts tab of Stock Closing: every section's closing count for the
 * period's shifts (Kitchen included), who submitted it and its Receipt & Rejection,
 * with a link to the count (to see every product, correct it, or close / reopen it
 * for staff) and the counts as Excel.
 */
export async function StaffCounts({ date, shifts }: { date: string; shifts: CountShift[] }) {
  const [sections, summaries, movements] = await Promise.all([getStockSections(), getEntrySummaries(date, date), getMovementsForDate(date)]);
  const entryOf = (sectionId: string, shift: CountShift) => summaries.find((s) => s.sectionId === sectionId && s.shift === shift);
  const receiptsOf = (sectionId: string, shift: CountShift) => movements.filter((m) => m.sectionId === sectionId && m.shift === shift);

  return (
    <section className="space-y-3" data-testid="staff-counts">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-sm font-semibold">Closing counts</h3>
        <a
          href={`/api/admin/export${toQuery({ from: date, to: date })}`}
          className="inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline"
        >
          <Download className="size-4" /> Counts as Excel
        </a>
      </div>
      <div className="overflow-x-auto rounded-2xl border bg-card">
        <table className={cn("w-full text-sm", shifts.length > 1 && "min-w-[560px]")}>
          <thead className="text-xs text-muted-foreground">
            <tr className="border-b">
              <th className="px-4 py-2.5 text-left font-medium">Section</th>
              {shifts.map((s) => (
                <th key={s} className="px-4 py-2.5 text-left font-medium">
                  {SHIFT_LABEL[s]} closing
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y">
            {sections.map((section) => (
              <tr key={section.id} data-testid={`staff-counts-${section.slug}`}>
                <td className="px-4 py-3 font-medium">{section.name}</td>
                {shifts.map((s) => (
                  <td key={s} className="px-4 py-3">
                    <CountCell entry={entryOf(section.id, s)} />
                    <ReceiptsLine movements={receiptsOf(section.id, s)} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <RangeExport date={date} />
    </section>
  );
}

function CountCell({ entry }: { entry?: EntrySummary }) {
  const status = dayStatus(entry);
  if (!entry) return <StatusBadge status="PENDING" label="Not counted" />;
  const done = entry.status === "COMPLETED";
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <StatusBadge status={status} />
      {done && (
        <span className="text-xs text-muted-foreground">
          {entry.closingStaffName} · {formatTime(entry.closingSubmittedAt)}
        </span>
      )}
      {done && entry.lastEdit && (
        <span className="text-xs text-muted-foreground" data-testid="closing-edited">
          Edited by <span className="text-foreground">{entry.lastEdit.by ?? "someone"}</span> · {timeBeside(entry.lastEdit.at, entry.closingSubmittedAt)}
        </span>
      )}
      <Link href={`/admin/closing/counts/${entry.id}`} className="inline-flex items-center gap-0.5 text-xs font-medium text-primary hover:underline">
        View <ArrowRight className="size-3" />
      </Link>
    </div>
  );
}

function ReceiptsLine({ movements }: { movements: Movement[] }) {
  if (movements.length === 0) return <p className="mt-1 text-xs text-muted-foreground">Receipt & Rejection: none entered</p>;
  const last = lastEntry(movements)!;
  const receipts = movements.filter((m) => m.receipt).length;
  const rejections = movements.filter((m) => m.rejection).length;
  return (
    <details className="mt-1 text-xs">
      <summary className="cursor-pointer text-muted-foreground hover:text-foreground">
        Receipt {receipts} · Rejection {rejections} products · {last.by} {formatTime(last.at)}
      </summary>
      <table className="mt-1 w-full max-w-sm">
        <thead className="text-muted-foreground">
          <tr>
            <th className="py-0.5 text-left font-medium">Product</th>
            <th className="py-0.5 text-right font-medium">Receipt</th>
            <th className="py-0.5 text-right font-medium">Rejection</th>
          </tr>
        </thead>
        <tbody>
          {movements
            .toSorted((a, b) => a.productName.localeCompare(b.productName))
            .map((m) => (
              <tr key={m.productId}>
                <td className="py-0.5">{m.productName}</td>
                <td className="py-0.5 text-right tabular-nums">{formatQuantity(m.receipt)}</td>
                <td className="py-0.5 text-right tabular-nums">{formatQuantity(m.rejection)}</td>
              </tr>
            ))}
        </tbody>
      </table>
    </details>
  );
}

/** Counts of several days as one Excel file. */
function RangeExport({ date }: { date: string }) {
  return (
    <details className="text-sm">
      <summary className="cursor-pointer text-muted-foreground hover:text-foreground">Export counts for several days</summary>
      <form method="get" action="/api/admin/export" className="mt-2 flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
          From <Input key={date} type="date" name="from" defaultValue={addDays(date, -6)} className="h-9 w-40" required />
        </label>
        <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
          To <Input key={date} type="date" name="to" defaultValue={date} className="h-9 w-40" required />
        </label>
        <button type="submit" className={buttonVariants({ variant: "outline" })}>
          <Download /> Download Excel
        </button>
      </form>
    </details>
  );
}
