"use client";

import { useState } from "react";
import { Lock } from "lucide-react";
import { requestCashLockAll } from "@/actions/cash";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { Button } from "@kg/ui/button";
import { useAction } from "@/hooks/use-action";
import { reconcile } from "@kg/core/cash";
import type { AdminCashRow } from "@/lib/data/cash";

/** "Lock all ready": everyone submitted with saved Vista figures, as lock requests (staff OK on) or locked now (off). */
export function LockAll({ date, ready, approval, onDone }: { date: string; ready: AdminCashRow[]; approval: boolean; onDone: () => void }) {
  const [open, setOpen] = useState(false);
  const action = useAction(requestCashLockAll);
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-primary/30 bg-primary/5 p-3">
        <p className="text-sm">
          <span className="font-medium">{ready.length}</span> ready to lock ({approval ? "submitted" : "submitted or waiting for OK"}, Vista figures saved).
        </p>
        <Button onClick={() => setOpen(true)} data-testid="lock-all">
          <Lock /> Lock all ready
        </Button>
      </div>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title={approval ? `Send lock requests for ${date.split("-").reverse().join("-")}?` : `Lock everyone ready for ${date.split("-").reverse().join("-")}?`}
        description={approval ? "Each record locks when its owner confirms. This cannot be undone." : "This cannot be undone."}
        confirmLabel={approval ? `Send ${ready.length} lock request${ready.length === 1 ? "" : "s"}` : `Lock ${ready.length} now`}
        pending={action.pending}
        onConfirm={async () => {
          await action.run({
            approval,
            items: ready.map((r) => ({
              declarationId: r.declaration!.id,
              version: r.declaration!.version,
              vistaCash: r.recon!.expectedCash!,
              vistaCard: r.recon!.expectedCard!,
            })),
          });
          setOpen(false);
          onDone();
        }}
      >
        <ul className="max-h-[50dvh] space-y-1 overflow-y-auto text-sm" data-testid="lock-all-list">
          {ready.map((r) => {
            const res = reconcile(r.declaration!, { cash: r.recon!.expectedCash!, card: r.recon!.expectedCard! });
            return (
              <li key={r.userId} className="rounded-lg border p-2">
                <p className="font-medium">{r.fullName}</p>
                <p className="text-muted-foreground">{res.summary}</p>
              </li>
            );
          })}
        </ul>
      </ConfirmDialog>
    </>
  );
}
