"use client";

import { useEffect, useState } from "react";
import { Clock } from "lucide-react";
import { cn } from "cn";

/** The time, every 15 seconds; null until the page is running in the browser. */
export function useNow(): number | null {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const first = setTimeout(tick, 0);
    const timer = setInterval(tick, 15_000);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, []);
  return now;
}

export const minutesSince = (at: Date, now: number) => Math.max(0, Math.floor((now - new Date(at).getTime()) / 60_000));

/** How long an order has waited: amber from 5 minutes, red from 10 (`calm`: never, as before an interval). */
export function WaitTime({ since, calm = false }: { since: Date; calm?: boolean }) {
  const now = useNow();
  if (now === null) return null;
  const minutes = minutesSince(since, now);
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-md border px-2 py-1 text-sm font-semibold whitespace-nowrap tabular-nums",
        calm || minutes < 5
          ? "bg-muted text-muted-foreground"
          : minutes < 10
            ? "border-amber-300 bg-amber-50 text-amber-800"
            : "border-red-300 bg-red-50 text-red-700",
      )}
      data-testid="qr-wait"
    >
      <Clock className="size-4" aria-hidden /> {minutes < 1 ? "Just now" : `${minutes} min`}
    </span>
  );
}
