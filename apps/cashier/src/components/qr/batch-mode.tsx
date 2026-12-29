"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Layers, Power, Timer } from "lucide-react";
import { cn } from "cn";
import { startQrBatchMode, stopQrBatchMode } from "@/actions/qr-batches";
import { useAction } from "@/hooks/use-action";
import { Button } from "@kg/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@kg/ui/dialog";
import { DEFAULT_TIMER_MINUTES, INTERVAL_MINUTES, TIMER_CHOICES, type BatchMode } from "@kg/qr/batches";

/** A section's mode that is on, as the screen shows it. Times are "8:20 pm"; `ms…` count from when the page was made. */
export type ModeOn = {
  sectionId: string;
  sectionName: string;
  mode: BatchMode;
  minutes: number;
  /** When it turns off by itself (Interval Mode) or the day ends (timer mode). */
  endsAt: string;
  /** When the group collecting now closes. */
  groupEnds: string;
  msToGroupEnd: number;
  /** Orders in the group collecting now. */
  collecting: number;
};

const clock = (ms: number) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

/**
 * Counts down to `ms` after the page was made, without trusting this device's clock against the
 * server's, and reloads the page once that time has passed, so a group closes on screen on time.
 */
function useCountdown(ms: number | null): number | null {
  const router = useRouter();
  const [left, setLeft] = useState<number | null>(ms);
  useEffect(() => {
    if (ms === null) return;
    const start = performance.now();
    const tick = setInterval(() => setLeft(Math.max(0, ms - (performance.now() - start))), 1000);
    // A little after the server's time, so the reload finds the group closed.
    const reload = setTimeout(() => router.refresh(), ms + 1500);
    return () => {
      clearInterval(tick);
      clearTimeout(reload);
    };
  }, [ms, router]);
  return ms === null ? null : (left ?? ms);
}

/** The button in the screen's tools that turns Interval Mode or timer mode on for the section shown. */
export function BatchModeButton({ sectionId, sectionName }: { sectionId: string; sectionName: string }) {
  const [open, setOpen] = useState(false);
  const [minutes, setMinutes] = useState<number>(DEFAULT_TIMER_MINUTES);
  const action = useAction(startQrBatchMode);
  const start = async (mode: BatchMode) => {
    if (await action.run({ sectionId, mode, ...(mode === "timer" && { minutes }) })) setOpen(false);
  };
  return (
    <>
      <Button size="lg" variant="outline" onClick={() => setOpen(true)} aria-label="Interval Mode" data-testid="qr-batch-open">
        <Layers /> <span className="hidden sm:inline">Interval Mode</span>
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Group orders for {sectionName}</DialogTitle>
            <DialogDescription>
              New orders stop ringing and printing one by one. They are grouped, and each group prints as one staff KOT and one group KOT for the kitchen.
            </DialogDescription>
          </DialogHeader>
          <section className="grid gap-2 rounded-lg border p-3">
            <h3 className="font-semibold">Interval Mode</h3>
            <p className="text-sm text-muted-foreground">
              One group for the interval crowd. It turns off by itself after {INTERVAL_MINUTES} minutes, or when you turn it off.
            </p>
            <Button size="lg" disabled={action.pending} onClick={() => start("interval")} data-testid="qr-batch-interval">
              <Layers /> Start Interval Mode
            </Button>
          </section>
          <section className="grid gap-2 rounded-lg border p-3">
            <h3 className="font-semibold">Timer mode</h3>
            <p className="text-sm text-muted-foreground">A new group every few minutes, until you turn it off (or 6 AM).</p>
            <div className="grid grid-cols-4 gap-2" role="radiogroup" aria-label="Minutes in each group">
              {TIMER_CHOICES.map((m) => (
                <button
                  key={m}
                  type="button"
                  role="radio"
                  aria-checked={minutes === m}
                  onClick={() => setMinutes(m)}
                  className={cn(
                    "min-h-12 rounded-lg border-2 text-lg font-bold tabular-nums",
                    minutes === m ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:bg-muted",
                  )}
                  data-testid={`qr-batch-minutes-${m}`}
                >
                  {m} min
                </button>
              ))}
            </div>
            <Button size="lg" variant="outline" disabled={action.pending} onClick={() => start("timer")} data-testid="qr-batch-timer">
              <Timer /> Start timer mode, every {minutes} min
            </Button>
          </section>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              Back
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** The bar over the orders while a mode is on: what is happening, the countdown, and Turn off. */
export function BatchModeBar({ on, canChange, showSection }: { on: ModeOn; canChange: boolean; showSection: boolean }) {
  const left = useCountdown(on.msToGroupEnd);
  const action = useAction(stopQrBatchMode);
  const interval = on.mode === "interval";
  const where = showSection ? `${on.sectionName}: ` : "";
  return (
    <div
      role="status"
      className="flex flex-wrap items-center gap-3 rounded-lg border-2 border-indigo-500 bg-indigo-50 p-3 text-indigo-950"
      data-testid="qr-batch-on"
    >
      <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-indigo-600 text-white">
        {interval ? <Layers className="size-6" aria-hidden /> : <Timer className="size-6" aria-hidden />}
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-lg font-bold">
          {where}
          {interval ? "Interval Mode is on" : `Timer mode: a group every ${on.minutes} min`}
        </p>
        <p className="text-sm">
          New orders are grouped, with no sound. {interval ? `Turns off by itself at ${on.endsAt}.` : `This group closes at ${on.groupEnds}.`}
        </p>
      </div>
      {left !== null && (
        <span className="rounded-lg bg-white px-3 py-1 text-2xl font-bold tabular-nums" aria-label={`${clock(left)} left`}>
          {clock(left)}
        </span>
      )}
      {canChange && (
        <Button
          size="lg"
          variant="outline"
          className="border-indigo-500 bg-white"
          disabled={action.pending}
          onClick={() => action.run({ sectionId: on.sectionId })}
          data-testid="qr-batch-off"
        >
          <Power /> Turn off
        </Button>
      )}
    </div>
  );
}
