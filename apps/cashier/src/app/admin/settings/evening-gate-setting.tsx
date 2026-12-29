"use client";

import { useState } from "react";
import { LockOpen, Undo2 } from "lucide-react";
import { openEveningEarly, undoEveningEarly } from "@/actions/evening-gate";
import { AutoRefresh } from "@/components/auto-refresh";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { usePermit } from "@/components/permit";
import { Button } from "@kg/ui/button";
import { useAction } from "@/hooks/use-action";
import type { EveningGate } from "@/lib/evening-gate";
import { eveningWaitingText } from "@/lib/evening-gate";

const time = (iso: string) => new Date(iso).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit" });

/**
 * Today's Evening closing in Settings (the only place it can be opened early): waiting for which Morning closings, open, or
 * opened early (by whom). Someone with Edit on Settings can open it early for a day a
 * section is not counted, and undo that until an Evening count has started.
 */
export function EveningGateSetting({ businessDate, gate }: { businessDate: string; gate: EveningGate }) {
  const [confirm, setConfirm] = useState<"open" | "undo" | null>(null);
  const { canEdit } = usePermit();
  const open = useAction(openEveningEarly);
  const undo = useAction(undoEveningEarly);
  const busy = open.pending || undo.pending;
  const waiting = !gate.open;
  const early = gate.override !== null && gate.pending.length > 0;
  // Opened early, then taken back after staff had started: it stays open for the day.
  const startedEarly = !waiting && gate.override === null && gate.pending.length > 0;

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 p-4 sm:px-5" data-testid="evening-gate">
      {waiting && <AutoRefresh seconds={15} paused={busy || confirm !== null} />}
      <div className="min-w-0">
        <p className="text-sm font-medium">{waiting ? "Locked for staff today" : early || startedEarly ? "Opened early today" : "Open today"}</p>
        <p className="text-sm text-muted-foreground">
          {waiting
            ? `${eveningWaitingText(gate.pending)}. It opens on its own once they are submitted.`
            : early
              ? `By ${gate.override!.byName} at ${time(gate.override!.at)}, before the morning closing of ${gate.pending.map((s) => s.name).join(", ")}.`
              : startedEarly
                ? `Evening counting has started before the morning closing of ${gate.pending.map((s) => s.name).join(", ")}, so it stays open today.`
                : gate.override
                  ? `Every morning closing is in (also opened early by ${gate.override.byName}).`
                  : "Every section's morning closing is in."}
        </p>
      </div>
      {canEdit && waiting && (
        <Button size="lg" variant="outline" onClick={() => setConfirm("open")} disabled={busy} data-testid="evening-open-early">
          <LockOpen /> Open evening closing now
        </Button>
      )}
      {canEdit && early && (
        <Button size="lg" variant="ghost" onClick={() => setConfirm("undo")} disabled={busy} data-testid="evening-undo">
          <Undo2 /> Undo
        </Button>
      )}
      <ConfirmDialog
        open={confirm === "open"}
        onOpenChange={(v) => setConfirm(v ? "open" : null)}
        title="Open the evening closing now?"
        description={`Evening staff can start the evening closing today without waiting for the morning closing of ${gate.pending
          .map((s) => s.name)
          .join(", ")}. This is recorded in the activity log.`}
        confirmLabel="Open evening closing"
        pending={open.pending}
        onConfirm={async () => {
          await open.run({ businessDate });
          setConfirm(null);
        }}
      />
      <ConfirmDialog
        open={confirm === "undo"}
        onOpenChange={(v) => setConfirm(v ? "undo" : null)}
        title="Lock the evening closing again?"
        description="Evening staff wait for every morning closing again. Not possible once an evening count has started."
        confirmLabel="Lock again"
        pending={undo.pending}
        onConfirm={async () => {
          await undo.run({ businessDate });
          setConfirm(null);
        }}
      />
    </div>
  );
}
