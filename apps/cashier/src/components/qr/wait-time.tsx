"use client";

import { useEffect, useState } from "react";
import { cn } from "cn";

const minutesSince = (at: number) => Math.max(0, Math.floor((Date.now() - at) / 60_000));

/** How long an order has waited: amber from 5 minutes, red from 10. */
export function WaitTime({ since }: { since: Date }) {
  const at = new Date(since).getTime();
  const [minutes, setMinutes] = useState<number | null>(null);
  useEffect(() => {
    const tick = () => setMinutes(minutesSince(at));
    const first = setTimeout(tick, 0);
    const timer = setInterval(tick, 15_000);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [at]);
  if (minutes === null) return null;
  return (
    <span
      className={cn("rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums", minutes >= 10 ? "bg-destructive text-white" : minutes >= 5 ? "bg-warning/25 text-foreground" : "bg-muted text-muted-foreground")}
      data-testid="qr-wait"
    >
      {minutes === 0 ? "just now" : `${minutes} min`}
    </span>
  );
}
