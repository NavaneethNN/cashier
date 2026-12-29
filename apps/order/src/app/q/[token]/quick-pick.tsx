"use client";

import { useState } from "react";
import { Check, Dices, RefreshCw, X } from "lucide-react";
import { cn } from "cn";
import { formatRupeesShort } from "@kg/core/cash";
import { type CartLine, quantityOf, setQuantity } from "@kg/qr/cart";
import type { GuestMenu } from "@kg/qr/orders";
import { itemLabel, lineKey } from "@kg/qr/pricing";
import { Button } from "@kg/ui/button";
import { DialogDescription, DialogTitle } from "@kg/ui/dialog";
import { Roll } from "@/components/roll";
import { SheetFooter } from "@/components/sheet";
import { type Kind, KINDS, type Pick, pickOne } from "@/lib/menu";

const LABEL: Record<Kind, string> = { eat: "To eat", drink: "To drink", sweet: "To finish" };

type Picks = Partial<Record<Kind, Pick>>;
/** Something of each kind the menu has now, other than what is shown already where there is a choice. */
const pickAll = (menu: GuestMenu, now: Picks = {}): Picks =>
  Object.fromEntries(KINDS.flatMap((k) => [pickOne(menu, k, now[k]?.item.id) ?? now[k]].flatMap((p) => (p ? [[k, p]] : []))));

/**
 * For guests who can't decide: something to eat, to drink and sweet, by chance. Each can be changed or left
 * out, and what is left goes into the order together. `menu` is already the veg or non-veg part they asked for.
 */
export function QuickPick({ menu, cart, onAdd, onClose }: { menu: GuestMenu; cart: CartLine[]; onAdd: (cart: CartLine[]) => void; onClose: () => void }) {
  const [picks, setPicks] = useState(() => pickAll(menu));
  const [out, setOut] = useState<Kind[]>([]);
  const kinds = KINDS.filter((k) => picks[k]);
  const chosen = kinds.filter((k) => !out.includes(k)).map((k) => picks[k]!);
  const priceOf = (p: Pick) => p.size?.pricePaise ?? p.item.pricePaise;
  const total = chosen.reduce((sum, p) => sum + priceOf(p), 0);
  const add = () => {
    onAdd(
      chosen.reduce((next, p) => {
        const id = lineKey({ itemId: p.item.id, sizeId: p.size?.id });
        return setQuantity(next, id, quantityOf(next, id) + 1);
      }, cart),
    );
    onClose();
  };
  return (
    <>
      <div className="flex shrink-0 items-start gap-3 px-5 pt-5 pb-3">
        <div className="min-w-0 flex-1">
          <DialogTitle className="font-headline text-[1.3125rem] min-[360px]:text-[1.625rem]">How about this?</DialogTitle>
          <DialogDescription className="mt-1.5 text-[15px] leading-snug">Change what you like, tap to leave one out.</DialogDescription>
        </div>
        <Button type="button" variant="ghost" className="-mt-1 -mr-2 size-11 rounded-full bg-white/7" aria-label="Close" onClick={onClose}>
          <X className="size-5" />
        </Button>
      </div>
      <ul className="min-h-0 flex-1 space-y-2 overflow-y-auto overscroll-contain px-5 pb-4">
        {kinds.map((k) => {
          const p = picks[k]!;
          const on = !out.includes(k);
          return (
            <li key={k} className="flex items-center rounded-3xl bg-white/5 pr-2">
              <button
                type="button"
                role="checkbox"
                aria-checked={on}
                className="flex min-h-19 min-w-0 flex-1 items-center gap-3 py-2.5 pl-4 text-left"
                onClick={() => setOut(on ? [...out, k] : out.filter((x) => x !== k))}
                data-testid={`guest-pick-${k}`}
              >
                <span
                  className={cn(
                    "flex size-6 shrink-0 items-center justify-center rounded-full",
                    on ? "gold text-primary-foreground" : "border border-white/25",
                  )}
                >
                  {on && <Check className="size-4" strokeWidth={3} aria-hidden />}
                </span>
                <span key={p.item.id} className={cn("step min-w-0 flex-1 transition-opacity duration-200", !on && "opacity-45")}>
                  <span className="block text-[13px] leading-5 text-muted-foreground tabular-nums">
                    {LABEL[k]} · {formatRupeesShort(priceOf(p))}
                  </span>
                  <span className="font-display block leading-snug font-semibold text-balance">{itemLabel(p.item.name, p.size?.name)}</span>
                </span>
              </button>
              <Button
                type="button"
                variant="ghost"
                className="press size-11 shrink-0 rounded-full text-(--highlight)"
                aria-label={`Another one ${LABEL[k].toLowerCase()}`}
                onClick={() => {
                  setPicks({ ...picks, [k]: pickOne(menu, k, p.item.id) ?? p });
                  setOut(out.filter((x) => x !== k));
                }}
                data-testid={`guest-pick-other-${k}`}
              >
                <RefreshCw className="size-[18px]" />
              </Button>
            </li>
          );
        })}
      </ul>
      <SheetFooter>
        <div className="flex gap-2">
          <Button
            type="button"
            variant="ghost"
            className="press size-14 shrink-0 rounded-full bg-white/8 hover:bg-white/12 dark:hover:bg-white/12"
            aria-label="Pick all again"
            onClick={() => {
              setPicks(pickAll(menu, picks));
              setOut([]);
            }}
            data-testid="guest-pick-again"
          >
            <Dices className="size-6 text-(--highlight)" />
          </Button>
          <Button
            type="button"
            className="press gold font-display h-14 min-w-0 flex-1 rounded-full border-0 text-[17px] font-semibold hover:bg-primary"
            disabled={chosen.length === 0}
            onClick={add}
            data-testid="guest-pick-add"
          >
            Add {chosen.length > 1 ? (chosen.length === 2 ? "both" : "all") : "it"} · <Roll value={total} text={formatRupeesShort} />
          </Button>
        </div>
      </SheetFooter>
    </>
  );
}
