import { HistorySummaryCards, OwnHistoryList, ownDays, RangePicker } from "@/components/cash-history";
import { Skeleton } from "@/components/ui/skeleton";
import type { CashSession } from "@/lib/auth/dal";
import { historyRange, summarizeHistory } from "@/lib/cash-history";
import { getCashHistory } from "@/lib/data/cash";
import { getBusinessDate } from "@/lib/dates";

/**
 * One person's own cash closing history: pick a day, this month, last month or
 * any dates, and see the shortage and excess they add up to. Used by staff
 * (/staff/cash/history) and duty officers (Admin → My Cash → History).
 */
export async function OwnHistory({
  session,
  path,
  params,
}: {
  session: CashSession;
  path: string;
  params: Record<string, string | string[] | undefined>;
}) {
  const range = historyRange(params, getBusinessDate());
  const { days } = await getCashHistory({ from: range.from, to: range.to, userId: session.userId });
  const mine = ownDays(days);
  return (
    <>
      <RangePicker path={path} range={range} />
      <h2 className="text-lg font-semibold" data-testid="history-label">
        {range.label}
      </h2>
      <HistorySummaryCards summary={summarizeHistory(mine)} own />
      <OwnHistoryList days={mine} />
    </>
  );
}

export function OwnHistorySkeleton() {
  return (
    <div className="space-y-3">
      <Skeleton className="h-9 w-full rounded-full" />
      <Skeleton className="h-16 w-full rounded-xl" />
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-16 rounded-2xl" />
        ))}
      </div>
      <Skeleton className="h-28 w-full rounded-2xl" />
      <Skeleton className="h-28 w-full rounded-2xl" />
    </div>
  );
}
