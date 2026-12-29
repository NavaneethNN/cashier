"use client";

import { useState } from "react";
import { Lock, LockOpen } from "lucide-react";
import { lockClosingSheet, unlockClosingSheet } from "@/actions/closing";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { useAction } from "@/hooks/use-action";
import { summarize } from "@/lib/closing-sheet";
import { Button } from "@kg/ui/button";
import type { SheetViewData } from "./types";

export function LockButton({ data }: { data: Extract<SheetViewData, { kind: "location" }> }) {
  const [open, setOpen] = useState(false);
  const target = { date: data.date, period: data.period, sheet: data.sheet };
  const lock = useAction(() => lockClosingSheet(target));
  const unlock = useAction(() => unlockClosingSheet(target));
  const summary = summarize(data.rows);

  if (data.lock) {
    return (
      <>
        <Button variant="outline" onClick={() => setOpen(true)}>
          <LockOpen /> Unlock
        </Button>
        <ConfirmDialog
          open={open}
          onOpenChange={setOpen}
          title={`Unlock ${data.title} ${data.periodTitle.toLowerCase()} closing?`}
          description="The sheet and its Vista report become editable again. Staff counts stay closed."
          confirmLabel="Unlock"
          pending={unlock.pending}
          onConfirm={async () => {
            if (await unlock.run()) setOpen(false);
          }}
        />
      </>
    );
  }

  const blocked = data.missingReport
    ? `Upload the ${data.missingReport} Vista report first`
    : !data.ready
      ? `Waiting for ${data.waitingFor.join(" and ")}`
      : null;
  return (
    <>
      <Button onClick={() => setOpen(true)} disabled={blocked !== null} title={blocked ?? undefined} data-testid="closing-lock">
        <Lock /> Lock closing
      </Button>
      {blocked && <span className="self-center text-xs text-muted-foreground">{blocked}</span>}
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title={`Lock ${data.title} ${data.periodTitle.toLowerCase()} closing?`}
        description={
          <>
            {summary.short} shortage{summary.short === 1 ? "" : "s"} · {summary.excess} excess · {summary.even} balanced
            {summary.adjusted > 0 && ` · ${summary.adjusted} adjusted`}. Staff counts for {data.sections.map((s) => s.name).join(" and ")} will be closed.
          </>
        }
        confirmLabel="Lock closing"
        pending={lock.pending}
        onConfirm={async () => {
          if (await lock.run()) setOpen(false);
        }}
      />
    </>
  );
}
