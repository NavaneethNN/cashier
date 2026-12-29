"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { BellRing, Loader2, Lock, LockKeyhole, PencilLine, Send, Undo2 } from "lucide-react";
import { cancelCashRequest, requestCashLock } from "@/actions/cash";
import { Breakdown, ResultTable } from "@/components/cash";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { usePermit } from "@/components/permit";
import { Button } from "@kg/ui/button";
import { useAction } from "@/hooks/use-action";
import type { AdminCashRow } from "@/lib/data/cash";
import { formatDateTime } from "@kg/core/dates";
import { Correction } from "./correction";

/** One person: their notes and card (read-only), any pending request, correction and lock. */
export function Details({
  row,
  date,
  vistaCash,
  vistaCard,
  vistaSaved,
  editing,
  approval,
  onEditing,
}: {
  row: AdminCashRow;
  date: string;
  vistaCash: number | null;
  vistaCard: number | null;
  vistaSaved: boolean;
  editing: boolean;
  approval: boolean;
  onEditing: (on: boolean) => void;
}) {
  const router = useRouter();
  const d = row.declaration!;
  const savedVista = row.recon?.expectedCash != null && row.recon.expectedCard != null;
  const [confirmLock, setConfirmLock] = useState(false);
  const { canEdit } = usePermit();
  const lock = useAction(requestCashLock);
  const cancel = useAction(cancelCashRequest);
  const slug = row.username;

  async function sendLock() {
    const ok = await lock.run({
      declarationId: d.id,
      version: d.version,
      approval,
      vistaCash: row.recon?.expectedCash ?? undefined,
      vistaCard: row.recon?.expectedCard ?? undefined,
    });
    setConfirmLock(false);
    router.refresh();
    return ok;
  }

  return (
    <div className="space-y-4 border-t bg-muted/30 px-4 py-4" data-testid={`cash-details-${slug}`}>
      {d.status === "LOCKED" ? (
        <div className="space-y-1 text-sm">
          <p className="flex items-center gap-2 font-medium text-success">
            <LockKeyhole className="size-4" /> Locked{row.recon?.lockedAt ? ` · ${formatDateTime(row.recon.lockedAt)}` : ""}. Nobody can change it.
          </p>
          {d.notice && (
            <p className="flex items-center gap-2 text-muted-foreground" data-testid={`lock-notice-${slug}`}>
              <BellRing className="size-4 shrink-0" />
              Locked without {row.fullName}&apos;s OK. {d.notice.seenAt ? `They saw it ${formatDateTime(d.notice.seenAt)}.` : "They have not seen it yet."}
            </p>
          )}
        </div>
      ) : d.pending ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-warning/40 bg-warning/10 p-3 text-sm">
          <span className="flex items-center gap-2 font-medium text-warning">
            <Send className="size-4" />
            {d.pending.kind === "EDIT" ? `Awaiting ${row.fullName}'s approval` : `Awaiting ${row.fullName}'s confirmation`}
          </span>
          {canEdit && !row.own && (
            <span className="flex flex-wrap gap-2">
              {!approval && d.pending.kind === "LOCK" && savedVista && (
                <Button size="sm" onClick={() => setConfirmLock(true)} data-testid={`lock-now-${slug}`}>
                  <Lock /> Lock now
                </Button>
              )}
              <Button
                variant="outline"
                size="sm"
                disabled={cancel.pending}
                data-testid={`cancel-request-${slug}`}
                onClick={async () => {
                  if (await cancel.run({ requestId: d.pending!.id })) router.refresh();
                }}
              >
                {cancel.pending ? <Loader2 className="animate-spin" /> : <Undo2 />} Withdraw request
              </Button>
            </span>
          )}
        </div>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-xl border bg-card p-3">
          <h3 className="mb-1 text-sm font-medium">
            {d.pending?.kind === "EDIT" && d.pending.changes ? "Correction sent (submitted → corrected)" : `Declared by ${row.fullName}`}
          </h3>
          {d.pending?.kind === "EDIT" && d.pending.changes ? (
            <Breakdown
              counts={d.pending.changes.after.counts}
              card={d.pending.changes.after.card}
              compare={d.pending.changes.before}
              change={d.change}
              changeTo={row.changeTo ?? undefined}
              voucher={d.voucher}
            />
          ) : (
            <Breakdown counts={d.counts} card={d.card} change={d.change} changeTo={row.changeTo ?? undefined} voucher={d.voucher} />
          )}
        </div>
        <div className="rounded-xl border bg-card p-3">
          <h3 className="mb-1 text-sm font-medium">Result</h3>
          {d.pending ? (
            <ResultTable cash={d.pending.cash} card={d.pending.card} vistaCash={d.pending.expectedCash} vistaCard={d.pending.expectedCard} />
          ) : d.status === "LOCKED" && row.recon?.expectedCash != null && row.recon.expectedCard != null ? (
            <ResultTable cash={d.cash} card={d.card} vistaCash={row.recon.expectedCash} vistaCard={row.recon.expectedCard} testId={`locked-result-${slug}`} />
          ) : vistaCash !== null && vistaCard !== null ? (
            <ResultTable cash={d.cash} card={d.card} vistaCash={vistaCash} vistaCard={vistaCard} />
          ) : (
            <p className="text-sm text-muted-foreground">Awaiting Vista figures</p>
          )}
        </div>
      </div>

      {!canEdit ? null : d.status === "SUBMITTED" && row.own ? (
        <p className="text-sm text-muted-foreground" data-testid={`own-cash-note-${slug}`}>
          This is your own cash, so someone else with Cash & Card access enters its Vista figures, corrects it and locks it.
        </p>
      ) : (
        d.status === "SUBMITTED" &&
        (editing ? (
          <Correction row={row} vistaCash={row.recon?.expectedCash ?? null} vistaCard={row.recon?.expectedCard ?? null} onClose={() => onEditing(false)} />
        ) : (
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="lg" onClick={() => onEditing(true)} data-testid={`correct-${slug}`}>
              <PencilLine /> Correct figures
            </Button>
            <Button
              size="lg"
              disabled={!savedVista || !vistaSaved}
              onClick={() => setConfirmLock(true)}
              data-testid={`lock-${slug}`}
              title={savedVista ? undefined : "Vista figures required"}
            >
              <Lock /> Lock
            </Button>
          </div>
        ))
      )}

      {savedVista && (
        <ConfirmDialog
          open={confirmLock}
          onOpenChange={setConfirmLock}
          title={`Lock ${row.fullName}'s cash for ${date.split("-").reverse().join("-")}?`}
          description={approval ? `Locks when ${row.fullName} confirms. This cannot be undone.` : "This cannot be undone."}
          confirmLabel={approval ? "Send lock request" : "Lock now"}
          pending={lock.pending}
          onConfirm={sendLock}
        >
          <div data-testid={`lock-confirm-${slug}`}>
            <ResultTable cash={d.cash} card={d.card} vistaCash={row.recon!.expectedCash!} vistaCard={row.recon!.expectedCard!} />
          </div>
        </ConfirmDialog>
      )}
    </div>
  );
}
