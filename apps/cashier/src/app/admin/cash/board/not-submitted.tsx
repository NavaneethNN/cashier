"use client";

import { useState } from "react";
import { Undo2, X } from "lucide-react";
import { reopenCash } from "@/actions/cash";
import { usePermit } from "@/components/permit";
import { Button } from "@kg/ui/button";
import { useAction } from "@/hooks/use-action";
import type { AdminCashRow } from "@/lib/data/cash";
import { addDays, formatTime, getBusinessDate } from "@kg/core/dates";
import { formatClock } from "@/lib/shifts";

/** Not declared yet: when the person can still declare, and a way to reopen a closed window. */
export function NotSubmitted({ row, date }: { row: AdminCashRow; date: string }) {
  const { run, pending } = useAction(reopenCash);
  const [choosing, setChoosing] = useState(false);
  const { canEdit } = usePermit();
  const w = row.window;
  const today = getBusinessDate();
  const canReopen = canEdit && !row.own && date <= today && date >= addDays(today, -1) && !row.weekOff;
  const when =
    w.state === "NOT_YET" && w.opensAt
      ? `Opens at ${formatClock(row.shift!.startMinute)}.`
      : w.state === "OPEN"
        ? `${w.reopenedUntil ? "Reopened: can" : "Can"} declare until ${formatTime(w.closesAt)}.`
        : w.state === "CLOSED"
          ? `Closed at ${formatTime(w.closesAt)}.`
          : "";
  return (
    <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
      <span className="font-medium text-warning">Not submitted yet.</span>
      {when && (
        <span className="text-muted-foreground" data-testid={`cash-window-${row.username}`}>
          {when}
        </span>
      )}
      {canReopen &&
        (w.state === "CLOSED" || w.reopenedUntil) &&
        (choosing ? (
          <span className="flex flex-wrap items-center gap-1" role="group" aria-label={`Reopen for ${row.fullName}`}>
            <span className="text-xs text-muted-foreground">Let them declare for</span>
            {[30, 60, 120, 240].map((m) => (
              <Button
                key={m}
                size="sm"
                variant="outline"
                disabled={pending}
                data-testid={`reopen-${m}-${row.username}`}
                onClick={async () => {
                  if (await run({ userId: row.userId, businessDate: date, minutes: m })) setChoosing(false);
                }}
              >
                {m < 60 ? `${m} min` : `${m / 60} h`}
              </Button>
            ))}
            <Button size="sm" variant="ghost" onClick={() => setChoosing(false)} aria-label="Cancel">
              <X />
            </Button>
          </span>
        ) : (
          <Button size="sm" variant="outline" onClick={() => setChoosing(true)} data-testid={`reopen-${row.username}`}>
            <Undo2 /> {w.reopenedUntil ? "Extend" : "Reopen"}
          </Button>
        ))}
    </span>
  );
}
