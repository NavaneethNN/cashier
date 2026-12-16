"use client";

import { useRouter } from "next/navigation";
import { CheckCircle2, Loader2, LockKeyhole, PencilLine, ShieldCheck } from "lucide-react";
import { approveCashEdit, confirmCashLock, dismissCashLockNotice } from "@/actions/cash";
import { Breakdown, ResultTable } from "@/components/cash";
import { Button } from "@/components/ui/button";
import { useAction } from "@/hooks/use-action";
import { EDIT_AGREEMENT, editRequestMessage, reconcile } from "@/lib/cash";
import type { CashRequestView, StaffCashDay } from "@/lib/data/cash";
import { formatDate, formatDateTime } from "@/lib/dates";

/** The admin corrected the figures: the staff member sees what changed, the Vista figures and the result, then approves. */
export function EditRequest({ request, change = 0, voucher = 0 }: { request: CashRequestView; change?: number; voucher?: number }) {
  const router = useRouter();
  const action = useAction(approveCashEdit);
  const r = reconcile({ cash: request.cash, card: request.card }, { cash: request.expectedCash, card: request.expectedCard });
  return (
    <section className="space-y-4 rounded-2xl border-2 border-warning/50 bg-card p-4" data-testid="cash-edit-request">
      <div className="flex items-start gap-3">
        <PencilLine className="mt-0.5 size-6 shrink-0 text-warning" />
        <div>
          <h2 className="font-semibold">The admin corrected your cash</h2>
          <p className="text-xs text-muted-foreground">Sent {formatDateTime(request.requestedAt)}</p>
        </div>
      </div>
      <p className="text-base font-medium" data-testid="cash-edit-message">
        {editRequestMessage(r.overall)}
      </p>
      {request.changes && (
        <Breakdown counts={request.changes.after.counts} card={request.changes.after.card} compare={request.changes.before} change={change} voucher={voucher} />
      )}
      <ResultTable cash={request.cash} card={request.card} vistaCash={request.expectedCash} vistaCard={request.expectedCard} testId="cash-edit-result" />
      <p className="text-sm text-muted-foreground">{EDIT_AGREEMENT}</p>
      <Button
        size="lg"
        className="h-12 w-full text-base"
        disabled={action.pending}
        data-testid="cash-approve"
        onClick={async () => {
          if (await action.run({ requestId: request.id })) router.refresh();
        }}
      >
        {action.pending ? <Loader2 className="animate-spin" /> : <CheckCircle2 />} Approve
      </Button>
    </section>
  );
}

/** The admin is locking: the staff member checks the final figures and presses OK. */
export function LockRequest({ request }: { request: CashRequestView }) {
  const router = useRouter();
  const action = useAction(confirmCashLock);
  return (
    <section className="space-y-4 rounded-2xl border-2 border-primary/50 bg-card p-4" data-testid="cash-lock-request">
      <div className="flex items-start gap-3">
        <ShieldCheck className="mt-0.5 size-6 shrink-0 text-primary" />
        <div>
          <h2 className="font-semibold">Check and lock today&apos;s cash</h2>
          <p className="text-xs text-muted-foreground">Sent by the admin {formatDateTime(request.requestedAt)}</p>
        </div>
      </div>
      <p className="text-sm">These are your final figures and the Vista figures. When you press OK they are locked and can never change.</p>
      <ResultTable cash={request.cash} card={request.card} vistaCash={request.expectedCash} vistaCard={request.expectedCard} testId="cash-lock-result" />
      <Button
        size="lg"
        className="h-12 w-full text-base"
        disabled={action.pending}
        data-testid="cash-lock-ok"
        onClick={async () => {
          if (await action.run({ requestId: request.id })) router.refresh();
        }}
      >
        {action.pending ? <Loader2 className="animate-spin" /> : <CheckCircle2 />} OK
      </Button>
    </section>
  );
}

/** The admin locked the figures without asking (Settings): the staff member is told, and OK puts it away in their history. */
export function LockedNotice({ day, today }: { day: StaffCashDay; today: boolean }) {
  const router = useRouter();
  const action = useAction(dismissCashLockNotice);
  const r = day.locked;
  return (
    <section className="space-y-4 rounded-2xl border-2 border-success/50 bg-card p-4" data-testid={`cash-locked-notice-${day.businessDate}`}>
      <div className="flex items-start gap-3">
        <LockKeyhole className="mt-0.5 size-6 shrink-0 text-success" />
        <div>
          <h2 className="font-semibold">The admin locked {today ? "today's" : `${formatDate(day.businessDate)}'s`} cash</h2>
          <p className="text-xs text-muted-foreground">Locked {formatDateTime(r?.lockedAt ?? day.notice!.createdAt)}</p>
        </div>
      </div>
      <p className="text-sm">These are your figures and the Vista figures. They are locked and can never change.</p>
      {r && r.expectedCash !== null && r.expectedCard !== null && (
        <ResultTable cash={day.cash} card={day.card} vistaCash={r.expectedCash} vistaCard={r.expectedCard} testId="cash-locked-notice-result" />
      )}
      <Button
        size="lg"
        className="h-12 w-full text-base"
        disabled={action.pending}
        data-testid="cash-locked-notice-ok"
        onClick={async () => {
          if (await action.run({ declarationId: day.id })) router.refresh();
        }}
      >
        {action.pending ? <Loader2 className="animate-spin" /> : <CheckCircle2 />} OK
      </Button>
    </section>
  );
}
