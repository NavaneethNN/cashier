"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Send, X } from "lucide-react";
import { cn } from "cn";
import { requestCashEdit } from "@/actions/cash";
import { Breakdown, ResultTable } from "@/components/cash";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { DeclarationEditor } from "@/components/declaration-editor";
import { DOCKED_KEYPAD_SPACE } from "@/components/keypad";
import { Button } from "@kg/ui/button";
import { useAction } from "@/hooks/use-action";
import { clearDraft, loadDraft, saveDraft } from "@/lib/drafts";
import { type DeclarationInput, declarationText, editRequestMessage, formatRupees, parseDeclaration, reconcile, summarize } from "@kg/core/cash";
import type { AdminCashRow } from "@/lib/data/cash";
import { fixDraftKey } from "./drafts";

/** The admin corrects the figures; the staff member is asked to approve them (with the resulting shortage). */
export function Correction({
  row,
  vistaCash,
  vistaCard,
  onClose,
}: {
  row: AdminCashRow;
  vistaCash: number | null;
  vistaCard: number | null;
  onClose: () => void;
}) {
  const router = useRouter();
  const d = row.declaration!;
  const draftKey = fixDraftKey(d.id);
  const [value, setValue] = useState<DeclarationInput>(() => loadDraft<DeclarationInput>(draftKey, String(d.version)) ?? declarationText(d));
  const [version] = useState(d.version);
  const [keypad, setKeypad] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const action = useAction(requestCashEdit);
  const onKeypadChange = useCallback((o: boolean) => setKeypad(o), []);
  const typed = parseDeclaration(value);
  // The change cash handed over and the vouchers are part of the cash; the correction edits notes, coins and card only.
  const parsed = typed.ok
    ? { ok: true as const, figures: { ...typed.figures, cash: typed.figures.cash + d.change + d.voucher, change: d.change, voucher: d.voucher } }
    : typed;
  const changed = parsed.ok && (parsed.figures.card !== d.card || Object.entries(parsed.figures.counts).some(([k, n]) => (d.counts[Number(k)] ?? 0) !== n));
  const both = vistaCash !== null && vistaCard !== null;
  const result = parsed.ok && both ? reconcile(parsed.figures, { cash: vistaCash, card: vistaCard }) : null;
  const stale = d.version !== version;
  const [initialText] = useState(() => JSON.stringify(declarationText(d)));

  // Keep the correction on this device until it is sent or cancelled.
  useEffect(() => {
    if (JSON.stringify(value) === initialText) clearDraft(draftKey);
    else saveDraft(draftKey, value, String(version));
  }, [draftKey, value, version, initialText]);

  async function send() {
    const ok = await action.run({ declarationId: d.id, version, figures: value });
    setConfirm(false);
    if (ok) {
      clearDraft(draftKey);
      onClose();
    }
    router.refresh();
  }

  return (
    <div
      className={cn("space-y-3 rounded-xl border-2 border-primary/30 bg-card p-3", keypad && DOCKED_KEYPAD_SPACE)}
      data-testid={`correction-${row.username}`}
    >
      <h3 className="font-medium">Correct {row.fullName}&apos;s figures</h3>
      {stale && (
        <p className="rounded-lg bg-destructive/10 p-2 text-sm text-destructive">
          {row.fullName}&apos;s record changed since you started. Close and reopen the correction.
        </p>
      )}
      {d.change > 0 && (
        <p className="rounded-lg bg-muted px-3 py-2 text-sm" data-testid="correction-change">
          Excludes {formatRupees(d.change)} change cash handed to {row.changeTo ?? "another staff member"}.
        </p>
      )}
      {d.voucher > 0 && (
        <p className="rounded-lg bg-muted px-3 py-2 text-sm" data-testid="correction-voucher">
          Excludes {formatRupees(d.voucher)} in vouchers (checked separately).
        </p>
      )}
      <DeclarationEditor
        value={value}
        onChange={setValue}
        errors={action.fieldErrors}
        disabled={action.pending}
        stickyClass="top-[6.5rem] lg:top-0"
        revealTop={190}
        onKeypadChange={onKeypadChange}
        idPrefix={`fix-${row.username}`}
      />
      {result && (
        <p className="rounded-lg border border-warning/40 bg-warning/10 p-3 text-sm" data-testid="correction-preview">
          {row.fullName} will be asked: “{editRequestMessage(result.overall)}”
          <br />
          <span className="text-muted-foreground">{summarize(result.cashDiff, result.cardDiff)}</span>
        </p>
      )}
      {!both && <p className="text-sm text-destructive">Enter and save both Vista figures first: the staff member is shown the resulting shortage.</p>}
      {!keypad && (
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="lg" onClick={onClose} disabled={action.pending}>
            <X /> Cancel
          </Button>
          <Button size="lg" disabled={!changed || !both || stale || action.pending} onClick={() => setConfirm(true)} data-testid="correction-send">
            <Send /> Send for approval
          </Button>
        </div>
      )}
      {parsed.ok && result && (
        <ConfirmDialog
          open={confirm}
          onOpenChange={setConfirm}
          title={`Send the correction to ${row.fullName}?`}
          description="Applied once they approve."
          confirmLabel="Send for approval"
          pending={action.pending}
          onConfirm={send}
        >
          <div className="max-h-[50dvh] space-y-3 overflow-y-auto">
            <Breakdown
              counts={parsed.figures.counts}
              card={parsed.figures.card}
              compare={{ counts: d.counts, card: d.card }}
              change={d.change}
              changeTo={row.changeTo ?? undefined}
              voucher={d.voucher}
            />
            <ResultTable cash={parsed.figures.cash} card={parsed.figures.card} vistaCash={vistaCash!} vistaCard={vistaCard!} />
          </div>
        </ConfirmDialog>
      )}
    </div>
  );
}
