"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRightLeft, CheckCircle2, Coins, HandCoins, Loader2, Undo2, XCircle } from "lucide-react";
import { dismissChangeCashNotice, putBackChangeCash, resendChangeCash, respondChangeCash, returnChangeCash } from "@/actions/change-cash";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { type ChangeReceiver, ReceiverOptions } from "@/components/declaration-editor";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAction } from "@/hooks/use-action";
import { amountText, formatRupees, NOTES, noteLabel, parseAmount, parseCount } from "@/lib/cash";
import { acceptanceText, HANDOVER_NOTE_MAX } from "@/lib/change-cash";
import type { HandoverView } from "@/lib/data/change-cash";
import { formatDate, formatDateTime } from "@/lib/dates";
import { clearDraft, loadDraft, saveDraft } from "@/lib/drafts";
import { cn } from "cn";

/** Something about change cash this staff member has to deal with. */
export type ChangeCashItem =
  | { kind: "answer"; h: HandoverView }
  | { kind: "return"; h: HandoverView; declared: boolean }
  | { kind: "waiting"; h: HandoverView }
  /** `receivers` null: change cash is turned off, so it can only be put back. */
  | { kind: "rejected"; h: HandoverView; receivers: ChangeReceiver[] | null; putBack: { declarationId: string; version: number } | null }
  | { kind: "closed"; h: HandoverView };

const person = (p: { fullName: string; username: string }) => `${p.fullName} (ID ${p.username})`;
const dayLabel = (iso: string, today: string) => (iso === today ? "today" : formatDate(iso));

export function ChangeCashInbox({ items, today }: { items: ChangeCashItem[]; today: string }) {
  if (items.length === 0) return null;
  return (
    <section className="space-y-3" data-testid="change-cash-inbox">
      {items.map((item) => (
        <Item key={`${item.kind}-${item.h.id}`} item={item} today={today} />
      ))}
    </section>
  );
}

function Card({ tone, icon: Icon, title, testId, children }: { tone: "warning" | "primary" | "success" | "destructive"; icon: typeof Coins; title: React.ReactNode; testId: string; children: React.ReactNode }) {
  const border = { warning: "border-warning/60", primary: "border-primary/40", success: "border-success/50", destructive: "border-destructive/50" }[tone];
  const color = { warning: "text-warning", primary: "text-primary", success: "text-success", destructive: "text-destructive" }[tone];
  return (
    <article className={cn("space-y-3 rounded-2xl border-2 bg-card p-4", border)} data-testid={testId}>
      <div className="flex items-start gap-3">
        <Icon className={cn("mt-0.5 size-6 shrink-0", color)} />
        <div className="min-w-0 flex-1">{title}</div>
      </div>
      {children}
    </article>
  );
}

function Item({ item, today }: { item: ChangeCashItem; today: string }) {
  const { h } = item;
  switch (item.kind) {
    case "answer":
      return <Answer h={h} today={today} />;
    case "return":
      return <Return h={h} today={today} declared={item.declared} />;
    case "waiting":
      return (
        <Card
          tone="primary"
          icon={HandCoins}
          testId={`change-waiting-${h.id}`}
          title={
            <>
              <h2 className="font-semibold">Change cash returned: waiting for the admin</h2>
              <p className="text-sm text-muted-foreground">
                {formatRupees(h.amount)} from {h.from.fullName} · {dayLabel(h.businessDate, today)} · returned {formatDateTime(h.returnedAt!)}
              </p>
            </>
          }
        >
          {null}
        </Card>
      );
    case "rejected":
      return <Rejected h={h} today={today} receivers={item.receivers} putBack={item.putBack} />;
    case "closed":
      return <Closed h={h} today={today} />;
  }
}

/** Sent to this (evening) person: Accept, with the acknowledgement, or Reject. */
function Answer({ h, today }: { h: HandoverView; today: string }) {
  const router = useRouter();
  const action = useAction(respondChangeCash);
  const [dialog, setDialog] = useState<"accept" | "reject" | null>(null);
  const [note, setNote] = useState("");
  const ack = acceptanceText(formatRupees(h.amount), person(h.from));
  const run = async (accept: boolean) => {
    if (await action.run({ id: h.id, accept, note })) {
      setDialog(null);
      router.refresh();
    }
  };
  return (
    <Card
      tone="warning"
      icon={HandCoins}
      testId={`change-answer-${h.id}`}
      title={
        <>
          <h2 className="font-semibold">
            {h.from.fullName} is giving you {formatRupees(h.amount)} change cash
          </h2>
          <p className="text-sm text-muted-foreground">
            For {dayLabel(h.businessDate, today)} · Staff ID {h.from.username} · sent {formatDateTime(h.createdAt)}
          </p>
        </>
      }
    >
      <p className="text-sm">Check the money you were given, then accept it. If you did not get it, or the amount is wrong, reject it.</p>
      <div className="grid grid-cols-2 gap-2">
        <Button size="lg" className="h-12 text-base" onClick={() => setDialog("accept")} data-testid="change-accept">
          <CheckCircle2 /> Accept
        </Button>
        <Button size="lg" variant="outline" className="h-12 text-base text-destructive" onClick={() => setDialog("reject")} data-testid="change-reject">
          <XCircle /> Reject
        </Button>
      </div>
      <ConfirmDialog
        open={dialog === "accept"}
        onOpenChange={(o) => !o && setDialog(null)}
        title={`Accept ${formatRupees(h.amount)} change cash?`}
        confirmLabel="I received it"
        pending={action.pending}
        onConfirm={() => run(true)}
      >
        <p className="rounded-lg border border-primary/30 bg-primary/5 px-3 py-2 text-sm font-medium" data-testid="change-ack">
          {ack}
        </p>
      </ConfirmDialog>
      <ConfirmDialog
        open={dialog === "reject"}
        onOpenChange={(o) => !o && setDialog(null)}
        title="Reject this change cash?"
        description={`${h.from.fullName} will be notified.`}
        confirmLabel="Reject"
        destructive
        pending={action.pending}
        onConfirm={() => run(false)}
      >
        <label className="grid gap-1 text-sm">
          <span className="text-xs font-medium text-muted-foreground">Reason (optional)</span>
          <textarea
            value={note}
            maxLength={HANDOVER_NOTE_MAX}
            onChange={(e) => setNote(e.target.value)}
            rows={2}
            placeholder="Reason"
            className="rounded-lg border bg-background px-3 py-2 text-base"
            data-testid="change-reject-note"
          />
        </label>
      </ConfirmDialog>
    </Card>
  );
}

/** Held by this (evening) person: once their own cash is submitted, "Cash closed" returns it. */
function Return({ h, today, declared }: { h: HandoverView; today: string; declared: boolean }) {
  const router = useRouter();
  const action = useAction(returnChangeCash);
  const [open, setOpen] = useState(false);
  const [returned, setReturned] = useState("");
  const p = parseAmount(returned);
  const matches = p.ok && p.value === h.amount;
  return (
    <Card
      tone={h.adminNote ? "warning" : "primary"}
      icon={HandCoins}
      testId={`change-return-${h.id}`}
      title={
        <>
          <h2 className="font-semibold">
            You hold {formatRupees(h.amount)} change cash from {h.from.fullName}
          </h2>
          <p className="text-sm text-muted-foreground">
            For {dayLabel(h.businessDate, today)} · accepted {formatDateTime(h.respondedAt!)}
          </p>
        </>
      }
    >
      <p className="rounded-lg bg-muted px-3 py-2 text-sm">{acceptanceText(formatRupees(h.amount), person(h.from))}</p>
      {h.adminNote && (
        <p className="rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-sm" data-testid="change-admin-note">
          <b>Returned by admin:</b> {h.adminNote}
        </p>
      )}
      {!declared && (
        <p className="text-sm text-muted-foreground" data-testid="change-close-first">
          Submit your own cash first.
        </p>
      )}
      <Button size="lg" className="h-12 w-full text-base" disabled={!declared} onClick={() => setOpen(true)} data-testid="change-cash-closed">
        <CheckCircle2 /> Cash closed
      </Button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title="Return the change cash"
        description={`Amount due: ${formatRupees(h.amount)}`}
        confirmLabel="Cash closed"
        pending={action.pending}
        onConfirm={async () => {
          if (!matches) return void action.setFieldErrors({ returned: `Must be ${formatRupees(h.amount)}` });
          if (await action.run({ id: h.id, returned })) {
            setOpen(false);
            router.refresh();
          }
        }}
      >
        <label className="grid gap-1 text-sm">
          <span className="text-xs font-medium text-muted-foreground">Change cash returned (₹)</span>
          <Input
            inputMode="decimal"
            autoComplete="off"
            value={returned}
            onChange={(e) => {
              setReturned(e.target.value.replace(/[^0-9.]/g, ""));
              action.setFieldErrors({});
            }}
            placeholder={amountText(h.amount)}
            className="h-12 text-right text-lg font-semibold tabular-nums"
            aria-invalid={action.fieldErrors.returned ? true : undefined}
            data-testid="change-returned"
          />
          <span className={cn("text-xs", action.fieldErrors.returned || (returned && !matches) ? "text-destructive" : "text-muted-foreground")}>
            {action.fieldErrors.returned ?? (returned && !matches ? `Must be ${formatRupees(h.amount)}` : "It goes to the admin to accept.")}
          </span>
        </label>
      </ConfirmDialog>
    </Card>
  );
}

/** This person's change cash was rejected: hand it to someone else, or put it back in their own cash. */
function Rejected({
  h,
  today,
  receivers,
  putBack,
}: {
  h: HandoverView;
  today: string;
  receivers: ChangeReceiver[] | null;
  putBack: { declarationId: string; version: number } | null;
}) {
  const router = useRouter();
  const resend = useAction(resendChangeCash);
  const back = useAction(putBackChangeCash);
  const [dialog, setDialog] = useState<"resend" | "back" | null>(null);
  const [to, setTo] = useState("");
  const draftKey = `kgc:change-back:${h.declarationId}`;
  const [counts, setCounts] = useState<{ notes: Record<string, string>; coins: string }>(
    () => loadDraft(draftKey, putBack ? String(putBack.version) : null) ?? { notes: {}, coins: "" },
  );
  const setCount = (next: typeof counts) => {
    setCounts(next);
    if (putBack) saveDraft(draftKey, next, String(putBack.version));
    back.setFieldErrors({});
  };
  let total = 0;
  for (const d of NOTES) {
    const p = parseCount(counts.notes[String(d)] ?? "");
    if (p.ok) total += d * p.value;
  }
  const coins = parseAmount(counts.coins);
  if (coins.ok) total += coins.value;
  return (
    <Card
      tone="destructive"
      icon={XCircle}
      testId={`change-rejected-${h.id}`}
      title={
        <>
          <h2 className="font-semibold">
            {h.to.fullName} rejected your {formatRupees(h.amount)} change cash
          </h2>
          <p className="text-sm text-muted-foreground">
            For {dayLabel(h.businessDate, today)} · {formatDateTime(h.respondedAt!)}
          </p>
        </>
      }
    >
      {h.rejectNote && (
        <p className="rounded-lg bg-muted px-3 py-2 text-sm" data-testid="change-reject-reason">
          “{h.rejectNote}”
        </p>
      )}
      <p className="text-sm">
        {receivers
          ? "The change cash is still part of your cash. Hand it to someone else, or put it back with your notes."
          : "The change cash is still part of your cash. Change cash is turned off, so put it back with your notes."}
      </p>
      <div className="grid gap-2 sm:grid-cols-2">
        {receivers && (
          <Button size="lg" className="h-12" disabled={receivers.length === 0} onClick={() => setDialog("resend")} data-testid="change-resend">
            <ArrowRightLeft /> Give to someone else
          </Button>
        )}
        {putBack ? (
          <Button size="lg" variant="outline" className="h-12" onClick={() => setDialog("back")} data-testid="change-put-back">
            <Undo2 /> Put it back in my cash
          </Button>
        ) : (
          <p className="text-xs text-muted-foreground sm:self-center">
            Your cash is locked or pending.
          </p>
        )}
      </div>
      <ConfirmDialog
        open={dialog === "resend"}
        onOpenChange={(o) => !o && setDialog(null)}
        title={`Give ${formatRupees(h.amount)} change cash to…`}
        confirmLabel="Send"
        pending={resend.pending}
        onConfirm={async () => {
          if (!to) return;
          if (await resend.run({ id: h.id, toUserId: to })) {
            setDialog(null);
            router.refresh();
          }
        }}
      >
        <select
          className="h-11 w-full rounded-lg border bg-background px-3 text-base"
          value={to}
          onChange={(e) => setTo(e.target.value)}
          aria-label="Give the change cash to"
          data-testid="change-resend-to"
        >
          <ReceiverOptions receivers={(receivers ?? []).filter((r) => r.id !== h.to.id)} />
        </select>
      </ConfirmDialog>
      {putBack && (
        <ConfirmDialog
          open={dialog === "back"}
          onOpenChange={(o) => !o && setDialog(null)}
          title="Put the change cash back in your cash"
          description={`Denominations for ${formatRupees(h.amount)}`}
          confirmLabel="Put it back"
          pending={back.pending}
          onConfirm={async () => {
            if (await back.run({ declarationId: putBack.declarationId, version: putBack.version, notes: counts.notes, coins: counts.coins })) {
              clearDraft(draftKey);
              setDialog(null);
              router.refresh();
            }
          }}
        >
          <div className="grid grid-cols-2 gap-2 text-sm" data-testid="change-put-back-form">
            {NOTES.map((d) => (
              <label key={d} className="flex items-center gap-2">
                <span className="w-12 font-semibold tabular-nums">{noteLabel(d)}</span>
                <span className="text-muted-foreground">×</span>
                <Input
                  inputMode="numeric"
                  autoComplete="off"
                  value={counts.notes[String(d)] ?? ""}
                  onChange={(e) => setCount({ ...counts, notes: { ...counts.notes, [String(d)]: e.target.value.replace(/[^0-9+]/g, "") } })}
                  placeholder="0"
                  className="h-10 text-right tabular-nums"
                  aria-invalid={back.fieldErrors[`note:${d}`] ? true : undefined}
                  data-testid={`change-back-${d}`}
                />
              </label>
            ))}
            <label className="col-span-2 flex items-center gap-2">
              <span className="w-12 font-semibold">Coins</span>
              <Input
                inputMode="decimal"
                autoComplete="off"
                value={counts.coins}
                onChange={(e) => setCount({ ...counts, coins: e.target.value.replace(/[^0-9.+]/g, "") })}
                placeholder="0"
                className="h-10 text-right tabular-nums"
                data-testid="change-back-coins"
              />
            </label>
            <p
              className={cn(
                "col-span-2 flex justify-between rounded-lg px-3 py-2 font-semibold tabular-nums",
                total === h.amount ? "bg-success/10 text-success" : "bg-muted",
              )}
              data-testid="change-back-total"
            >
              <span>Counted</span>
              <span>
                {formatRupees(total)} of {formatRupees(h.amount)}
              </span>
            </p>
          </div>
        </ConfirmDialog>
      )}
    </Card>
  );
}

/** The admin closed this person's change cash: they are told until they press OK. */
function Closed({ h, today }: { h: HandoverView; today: string }) {
  const router = useRouter();
  const action = useAction(dismissChangeCashNotice);
  return (
    <Card
      tone="success"
      icon={CheckCircle2}
      testId={`change-closed-${h.id}`}
      title={
        <>
          <h2 className="font-semibold">Your change cash is handed over and closed</h2>
          <p className="text-sm text-muted-foreground">
            {formatRupees(h.amount)} to {h.to.fullName} · {dayLabel(h.businessDate, today)} · closed by the admin {formatDateTime(h.confirmedAt!)}
          </p>
        </>
      }
    >
      <Button
        size="lg"
        className="h-12 w-full text-base"
        disabled={action.pending}
        onClick={async () => {
          if (await action.run({ id: h.id })) router.refresh();
        }}
        data-testid="change-closed-ok"
      >
        {action.pending ? <Loader2 className="animate-spin" /> : <CheckCircle2 />} OK
      </Button>
    </Card>
  );
}
