"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, Check, HandCoins, Undo2 } from "lucide-react";
import { reviewChangeCash } from "@/actions/change-cash";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { usePermit } from "@/components/permit";
import { Button } from "@kg/ui/button";
import { useAction } from "@/hooks/use-action";
import { formatRupees } from "@kg/core/cash";
import { HANDOVER_LABEL, HANDOVER_NOTE_MAX, type HandoverStatus } from "@/lib/change-cash";
import type { HandoverView } from "@/lib/data/change-cash";
import { formatDateTime } from "@kg/core/dates";
import { cn } from "cn";

const TONE: Record<HandoverStatus, string> = {
  PENDING: "border-border bg-muted text-muted-foreground",
  ACCEPTED: "border-primary/30 bg-primary/10 text-primary",
  REJECTED: "border-destructive/30 bg-destructive/10 text-destructive",
  RETURNED: "border-warning/40 bg-warning/10 text-warning",
  CONFIRMED: "border-success/30 bg-success/10 text-success",
};

/** The day's change cash: who gave whom how much, where it stands, and Accept / Send back once returned. */
export function ChangeCashPanel({
  handovers,
  viewerId,
}: {
  handovers: HandoverView[];
  /** The signed-in person: never accepts change cash they gave or took. */ viewerId: string;
}) {
  if (handovers.length === 0) return null;
  const toReview = handovers.filter((h) => h.status === "RETURNED" && h.from.id !== viewerId && h.to.id !== viewerId).length;
  return (
    <section className="rounded-2xl border bg-card" data-testid="admin-change-cash">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
        <h3 className="flex items-center gap-2 font-semibold">
          <HandCoins className="size-5 text-primary" /> Change cash
        </h3>
        {toReview > 0 && (
          <span className="rounded-full border border-warning/40 bg-warning/10 px-2.5 py-0.5 text-xs font-medium text-warning">{toReview} to accept</span>
        )}
      </header>
      <ul className="divide-y">
        {handovers.map((h) => (
          <Row key={h.id} h={h} own={h.from.id === viewerId || h.to.id === viewerId} />
        ))}
      </ul>
    </section>
  );
}

function Row({ h, own }: { h: HandoverView; own: boolean }) {
  const router = useRouter();
  const { canEdit } = usePermit();
  const action = useAction(reviewChangeCash);
  const [dialog, setDialog] = useState<"accept" | "back" | null>(null);
  const [note, setNote] = useState("");
  const run = async (accept: boolean) => {
    if (await action.run({ id: h.id, accept, note })) {
      setDialog(null);
      setNote("");
      router.refresh();
    }
  };
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3" data-testid={`admin-change-${h.from.username}`}>
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-x-1.5 font-medium">
          {h.from.fullName} <span className="font-mono text-xs text-muted-foreground">{h.from.username}</span>
          <ArrowRight className="size-4 text-muted-foreground" />
          {h.to.fullName} <span className="font-mono text-xs text-muted-foreground">{h.to.username}</span>
        </p>
        <p className="text-xs text-muted-foreground">
          Sent {formatDateTime(h.createdAt)}
          {h.respondedAt && ` · ${h.status === "REJECTED" ? "rejected" : "accepted"} ${formatDateTime(h.respondedAt)}`}
          {h.returnedAt && ` · returned ${formatDateTime(h.returnedAt)}`}
          {h.confirmedAt && ` · closed ${formatDateTime(h.confirmedAt)}`}
        </p>
        {h.rejectNote && <p className="text-xs text-destructive">Reason: “{h.rejectNote}”</p>}
        {h.adminNote && <p className="text-xs text-warning">Sent back: “{h.adminNote}”</p>}
      </div>
      <span className="text-base font-semibold tabular-nums">{formatRupees(h.amount)}</span>
      <span
        className={cn("inline-flex h-6 items-center rounded-full border px-2.5 text-xs font-medium whitespace-nowrap", TONE[h.status])}
        data-testid="admin-change-status"
      >
        {HANDOVER_LABEL[h.status].admin}
      </span>
      {canEdit && !own && h.status === "RETURNED" && (
        <span className="flex gap-2">
          <Button size="sm" onClick={() => setDialog("accept")} data-testid="admin-change-accept">
            <Check /> Accept
          </Button>
          <Button size="sm" variant="outline" onClick={() => setDialog("back")} data-testid="admin-change-send-back">
            <Undo2 /> Send back
          </Button>
        </span>
      )}
      <ConfirmDialog
        open={dialog === "accept"}
        onOpenChange={(o) => !o && setDialog(null)}
        title={`Accept ${formatRupees(h.amount)} change cash?`}
        description={`Returned by ${h.to.fullName} · given by ${h.from.fullName}`}
        confirmLabel="Accept"
        pending={action.pending}
        onConfirm={() => run(true)}
      />
      <ConfirmDialog
        open={dialog === "back"}
        onOpenChange={(o) => !o && setDialog(null)}
        title="Send the change cash back"
        description={`Returned to ${h.to.fullName} with your note.`}
        confirmLabel="Send back"
        pending={action.pending}
        onConfirm={() => run(false)}
      >
        <label className="grid gap-1 text-sm">
          <span className="text-xs font-medium text-muted-foreground">What needs fixing</span>
          <textarea
            value={note}
            maxLength={HANDOVER_NOTE_MAX}
            onChange={(e) => {
              setNote(e.target.value);
              action.setFieldErrors({});
            }}
            rows={2}
            placeholder="e.g. Only ₹1,500 was handed in"
            className={cn("rounded-lg border bg-background px-3 py-2 text-base", action.fieldErrors.note && "border-destructive")}
            data-testid="admin-change-note"
          />
        </label>
      </ConfirmDialog>
    </li>
  );
}
