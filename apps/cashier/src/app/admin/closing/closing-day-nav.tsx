"use client";

import { useRouter } from "next/navigation";
import { DayNav } from "@/components/day-nav";
import { toQuery } from "@/lib/search-params";

/** The business date of Stock Closing: another day opens at once, on the same period and sheet. */
export function ClosingDayNav({ date, today, period, sheet }: { date: string; today: string; period: string; sheet: string }) {
  const router = useRouter();
  return <DayNav date={date} today={today} max={today} go={(d) => router.push(`/admin/closing${toQuery({ date: d, period, sheet })}`)} />;
}
