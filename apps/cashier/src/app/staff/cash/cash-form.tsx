"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Send } from "lucide-react";
import { submitCash } from "@/actions/cash";
import { Breakdown } from "@/components/cash";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { type ChangeReceiver, DeclarationEditor } from "@/components/declaration-editor";
import { DOCKED_KEYPAD_SPACE } from "@/components/keypad";
import { Button } from "@kg/ui/button";
import { useAction } from "@/hooks/use-action";
import { type DeclarationInput, EMPTY_DECLARATION, formatRupees, liveTotals, parseDeclaration } from "@kg/core/cash";
import { cn } from "cn";

const subscribeNoop = () => () => {};

type Props = {
  userId: string;
  businessDate: string;
  /** Morning / Mid shifts: who change cash can go to. Undefined: no Change cash field. */
  receivers?: ChangeReceiver[];
  /** Change cash this person holds for the day (from Morning / Mid staff): not counted here. */
  holding?: { amount: number; from: string }[];
  /** Each voucher needs a live photo (Admin → Settings → Voucher photo); otherwise a description. */
  voucherPhoto: boolean;
};

/** Today's cash and card declaration. Kept on this device as a draft until submitted. */
export function CashForm(props: Props) {
  // Rendered again after hydration, with this device's draft.
  const hydrated = useSyncExternalStore(
    subscribeNoop,
    () => true,
    () => false,
  );
  return <CashFormInner key={hydrated ? "client" : "server"} restore={hydrated} {...props} />;
}

function CashFormInner({ userId, businessDate, restore, receivers, holding = [], voucherPhoto }: Props & { restore: boolean }) {
  const router = useRouter();
  const draftKey = `kgc:cash:${userId}:${businessDate}`;
  const [value, setValue] = useState<DeclarationInput>(() => {
    if (!restore) return EMPTY_DECLARATION;
    try {
      const d = JSON.parse(localStorage.getItem(draftKey) ?? "null") as DeclarationInput | null;
      if (d && typeof d === "object" && d.notes)
        return {
          notes: d.notes,
          coins: d.coins ?? "",
          card: d.card ?? "",
          ...(receivers ? { change: d.change ?? "", changeTo: receivers.some((r) => r.id === d.changeTo) ? d.changeTo : "" } : {}),
          vouchers: Array.isArray(d.vouchers)
            ? d.vouchers
                .filter((x) => x && typeof x === "object")
                .map((x) => ({
                  amount: typeof x.amount === "string" ? x.amount : "",
                  photoId: typeof x.photoId === "string" ? x.photoId : "",
                  description: typeof x.description === "string" ? x.description : "",
                }))
            : [],
        };
    } catch {}
    return EMPTY_DECLARATION;
  });
  const [keypad, setKeypad] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const action = useAction(submitCash);
  const onKeypadChange = useCallback((open: boolean) => setKeypad(open), []);

  const empty =
    Object.values(value.notes).every((t) => !t.trim()) && !value.coins.trim() && !value.card.trim() && !value.change?.trim() && !value.vouchers?.length;
  useEffect(() => {
    if (!restore) return;
    try {
      if (empty) localStorage.removeItem(draftKey);
      else localStorage.setItem(draftKey, JSON.stringify(value));
    } catch {}
  }, [value, empty, draftKey, restore]);

  const parsed = parseDeclaration(value, { voucherPhoto });
  const totals = liveTotals(value);
  const receiver = receivers?.find((r) => r.id === value.changeTo);
  // Change cash needs someone to give it to.
  const changeReady = totals.change === 0 || receiver !== undefined;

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
      {holding.length > 0 && (
        <p className="mb-4 rounded-xl border border-primary/30 bg-primary/5 px-3 py-2 text-sm" data-testid="cash-holding">
          Change cash held from{" "}
          {holding.map((h, i) => (
            <span key={i}>
              {i > 0 && ", "}
              <b>{h.from}</b> ({formatRupees(h.amount)})
            </span>
          ))}
          . Not included in this count.
        </p>
      )}
      <DeclarationEditor
        changeCash={receivers ? { receivers } : undefined}
        vouchers
        voucherPhoto={voucherPhoto}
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

      {!keypad && (
        <div
          data-cash-bar
          className="fixed inset-x-0 bottom-(--work-bar) z-30 border-t bg-card/95 pb-[max(0px,calc(env(safe-area-inset-bottom)-var(--work-bar)))] backdrop-blur"
        >
          <div className="mx-auto flex max-w-3xl items-center justify-between gap-3 px-4 py-3">
            <p className="min-w-0 text-sm">
              <span className="text-muted-foreground">Grand total </span>
              <span className="font-semibold tabular-nums">{formatRupees(totals.cash + totals.card)}</span>
            </p>
            <Button
              size="lg"
              className="h-12 min-w-28 shrink-0 text-base sm:min-w-36"
              disabled={!parsed.ok || !changeReady || action.pending}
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
        description="Submitted figures cannot be changed."
        confirmLabel="Submit"
        pending={action.pending}
        onConfirm={submit}
      >
        {parsed.ok && (
          <div className="max-h-[50dvh] overflow-y-auto" data-testid="cash-confirm">
            <Breakdown
              counts={parsed.figures.counts}
              card={parsed.figures.card}
              change={parsed.figures.change}
              changeTo={receiver?.fullName}
              voucher={parsed.figures.voucher}
            />
            {parsed.figures.change > 0 && receiver && (
              <p className="mt-2 rounded-lg border border-primary/30 bg-primary/5 px-3 py-2 text-xs">
                {receiver.fullName} will be asked to accept {formatRupees(parsed.figures.change)} change cash.
              </p>
            )}
            {parsed.figures.vouchers.length > 0 && (
              <p className="mt-2 rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-xs" data-testid="cash-confirm-vouchers">
                {parsed.figures.vouchers.length === 1 ? "1 voucher" : `${parsed.figures.vouchers.length} vouchers`} ({formatRupees(parsed.figures.voucher)})
                will be checked by the duty officer. A rejected voucher is taken off your cash.
              </p>
            )}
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
