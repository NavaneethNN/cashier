"use client";

import { usePathname, useRouter } from "next/navigation";
import { DayNav } from "@/components/day-nav";

export function OrdersDayNav({ date, today }: { date: string; today: string }) {
  const router = useRouter();
  const pathname = usePathname();
  return <DayNav date={date} today={today} max={today} go={(d) => router.push(d === today ? pathname : `${pathname}?date=${d}`)} />;
}
