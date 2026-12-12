"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Send } from "lucide-react";
import { submitCash } from "@/actions/cash";
import { Breakdown } from "@/components/cash";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { DeclarationEditor } from "@/components/declaration-editor";
import { DOCKED_KEYPAD_SPACE } from "@/components/keypad";
import { Button } from "@/components/ui/button";
import { useAction } from "@/hooks/use-action";
import { type DeclarationInput, EMPTY_DECLARATION, formatRupees, liveTotals, parseDeclaration } from "@/lib/cash";
import { cn } from "cn";

const subscribeNoop = () => () => {};

/** Today's cash and card declaration. Kept on this device as a draft until submitted. */
export function CashForm(props: { userId: string; businessDate: string }) {
  // Rendered again after hydration, with this device's draft.
  const hydrated = useSyncExternalStore(subscribeNoop, () => true, () => false);
  return <CashFormInner key={hydrated ? "client" : "server"} restore={hydrated} {...props} />;
}

function CashFormInner({ userId, businessDate, restore }: { userId: string; businessDate: string; restore: boolean }) {
  const router = useRouter();
  const draftKey = `kgc:cash:${userId}:${businessDate}`;
  const [value, setValue] = useState<DeclarationInput>(() => {
    if (!restore) return EMPTY_DECLARATION;
    try {
      const d = JSON.parse(localStorage.getItem(draftKey) ?? "null") as DeclarationInput | null;
      if (d && typeof d === "object" && d.notes) return { notes: d.notes, coins: d.coins ?? "", card: d.card ?? "" };
    } catch {}
    return EMPTY_DECLARATION;
  });
  const [keypad, setKeypad] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const action = useAction(submitCash);
  const onKeypadChange = useCallback((open: boolean) => setKeypad(open), []);

  const empty = Object.values(value.notes).every((t) => !t.trim()) && !value.coins.trim() && !value.card.trim();
  useEffect(() => {
    if (!restore) return;
    try {
      if (empty) localStorage.removeItem(draftKey);
      else localStorage.setItem(draftKey, JSON.stringify(value));
    } catch {}
  }, [value, empty, draftKey, restore]);

  const parsed = parseDeclaration(value);
  const totals = liveTotals(value);

  async function submit() {
    const ok = await action.run({ businessDate, figures: value });
    if (ok) {
      try {
        localStorage.removeItem(draftKey);
      } catch {}
      setConfirm(false);
      router.refresh();
    } else setConfirm(false);
  }

  return (
    <div className={cn(keypad && DOCKED_KEYPAD_SPACE)}>
      <DeclarationEditor
        value={value}
        onChange={(v) => {
          setValue(v);
          if (Object.keys(action.fieldErrors).length) action.setFieldErrors({});
        }}
        errors={action.fieldErrors}
        // Not before this device's draft is loaded: typing would be replaced by it.
        disabled={action.pending || !restore}
        onKeypadChange={onKeypadChange}
      />
      <p className="mt-3 text-xs text-muted-foreground">
        Saved on this phone as you type. After you submit, only the admin can correct it (you will be asked to approve).
      </p>

      {!keypad && (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t bg-card/95 pb-[env(safe-area-inset-bottom)] backdrop-blur">
          <div className="mx-auto flex max-w-3xl items-center justify-between gap-3 px-4 py-3">
            <p className="min-w-0 text-sm">
              <span className="text-muted-foreground">Grand total </span>
              <span className="font-semibold tabular-nums">{formatRupees(totals.cash + totals.card)}</span>
            </p>
            <Button
              size="lg"
              className="h-12 min-w-28 shrink-0 text-base sm:min-w-36"
              disabled={!parsed.ok || action.pending}
              onClick={() => setConfirm(true)}
              data-testid="cash-submit"
            >
              <Send /> Submit
            </Button>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title="Submit today's cash?"
        description="Check the figures. After submitting you cannot change them; only the admin can correct them, with your approval."
        confirmLabel="Submit"
        pending={action.pending}
        onConfirm={submit}
      >
        {parsed.ok && (
          <div className="max-h-[50dvh] overflow-y-auto" data-testid="cash-confirm">
            <Breakdown counts={parsed.figures.counts} card={parsed.figures.card} />
            <p className="mt-2 flex justify-between rounded-lg bg-muted px-3 py-2 font-semibold tabular-nums">
              <span>Grand total</span>
              <span>{formatRupees(parsed.figures.cash + parsed.figures.card)}</span>
            </p>
          </div>
        )}
        {action.pending && <Loader2 className="mx-auto animate-spin" />}
      </ConfirmDialog>
    </div>
  );
}
