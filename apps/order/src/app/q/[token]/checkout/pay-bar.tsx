"use client";

import { ChevronRight, Loader2 } from "lucide-react";
import { cn } from "cn";
import { SheetFooter } from "@/components/sheet";
import { glideTo } from "@/lib/motion";
import { formatRupeesShort } from "@kg/core/cash";
import type { Todo } from "./missing";

/**
 * The foot of the checkout: any error, the total, and Pay. While something is missing the button names it and
 * goes to it; `step` is what the guest is waiting for once they have paid.
 */
export function PayBar({
  error,
  soldOut,
  total,
  todo,
  step,
  needsSeat,
  seat,
  empty,
  onPlace,
}: {
  error: string | null;
  soldOut: boolean;
  total: number;
  todo: Todo | null;
  step: string | null;
  needsSeat: boolean;
  seat: string;
  /** Nothing in the cart. */
  empty: boolean;
  /** Opens the seat sheet. */
  onPlace: () => void;
}) {
  const pending = step !== null;
  return (
    <SheetFooter>
      {error && (
        <p
          role="alert"
          className="mb-3 max-h-32 overflow-y-auto rounded-xl bg-destructive/12 px-4 py-3 text-sm leading-normal text-destructive"
          data-testid="guest-error"
        >
          {error}
        </p>
      )}
      {soldOut && !error && <p className="mb-3 text-center text-sm text-destructive">Something in your cart just sold out.</p>}
      <div className="flex items-center gap-3">
        <span className="shrink-0 leading-tight">
          <span className="font-display block text-lg font-extrabold tabular-nums">{formatRupeesShort(total)}</span>
          <span className="block text-[11px] font-bold tracking-wider text-muted-foreground uppercase">To pay</span>
        </span>
        <button
          type={todo ? "button" : "submit"}
          onClick={(e) => {
            if (todo?.part === "seat") return onPlace();
            const missing = todo && e.currentTarget.form?.querySelector(`[data-part="${todo.part}"]`);
            if (!missing) return;
            glideTo(missing);
            missing.querySelector("input")?.focus({ preventScroll: true });
          }}
          className={cn(
            "press font-display flex h-14 min-w-0 flex-1 items-center justify-center gap-2 rounded-2xl text-[17px] font-extrabold tabular-nums disabled:opacity-90",
            todo && !pending ? "raised text-(--highlight)" : "gold",
          )}
          disabled={pending || empty}
          data-testid="guest-pay-online"
        >
          {pending && <Loader2 className="size-5 animate-spin" />}
          <span className="truncate">{step ?? todo?.label ?? `Pay ${formatRupeesShort(total)}${needsSeat ? ` · Seat ${seat}` : ""}`}</span>
          {!pending && !todo && <ChevronRight className="size-5 shrink-0" strokeWidth={2.75} />}
        </button>
      </div>
    </SheetFooter>
  );
}
