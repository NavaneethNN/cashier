"use client";

import { Minus, NotebookPen, Plus } from "lucide-react";
import { cn } from "cn";
import { Roll } from "@/components/roll";
import type { Line } from "@/lib/cart-lines";
import { formatRupeesShort } from "@kg/core/cash";
import { type CartLine, setQuantity } from "@kg/qr/cart";
import { lineKey } from "@kg/qr/pricing";
import { VegMark } from "../menu/veg-mark";

/** What is in the cart, with − and + on each line, "Add more items" and the note for the kitchen. */
export function CartSection({
  cart,
  lines,
  onCart,
  onClose,
  notes,
  onNotes,
}: {
  cart: CartLine[];
  lines: ReadonlyMap<string, Line>;
  onCart: (cart: CartLine[]) => void;
  /** Back to the menu: "Add more items", or the last line taken out. */
  onClose: () => void;
  notes: string;
  onNotes: (notes: string) => void;
}) {
  return (
    <section className="rounded-2xl bg-card px-4 pt-1.5 pb-1" data-part="cart">
      <ul data-testid="guest-cart">
        {cart.map((l) => {
          const key = lineKey(l);
          const line = lines.get(key);
          const gone = line?.available === false;
          const change = (quantity: number) => {
            const next = setQuantity(cart, key, quantity);
            onCart(next);
            if (next.length === 0) onClose();
          };
          return (
            <li key={key} className="flex items-start gap-3 py-3">
              <VegMark veg={line?.veg ?? true} className="mt-1" />
              <span className="min-w-0 flex-1 leading-snug">
                <span className="font-display block font-bold">{line?.name}</span>
                <span className={cn("block text-sm tabular-nums", gone ? "font-semibold text-destructive" : "text-muted-foreground")}>
                  {gone ? "Sold out, please remove" : formatRupeesShort(line?.pricePaise ?? 0)}
                </span>
              </span>
              <span className="raised flex h-9 w-[5.75rem] shrink-0 items-center justify-between rounded-lg text-(--highlight)">
                <button
                  type="button"
                  className="flex h-full w-8 items-center justify-center"
                  aria-label={`One less ${line?.name}`}
                  onClick={() => change(gone ? 0 : l.quantity - 1)}
                >
                  <Minus className="size-4" strokeWidth={3} />
                </button>
                <Roll value={l.quantity} className="font-display text-center font-extrabold" />
                <button
                  type="button"
                  className="flex h-full w-8 items-center justify-center disabled:opacity-40"
                  disabled={gone}
                  aria-label={`One more ${line?.name}`}
                  onClick={() => change(l.quantity + 1)}
                >
                  <Plus className="size-4" strokeWidth={3} />
                </button>
              </span>
              <span className="font-display w-16 shrink-0 pt-1.5 text-right font-semibold tabular-nums">
                {formatRupeesShort((line?.pricePaise ?? 0) * l.quantity)}
              </span>
            </li>
          );
        })}
      </ul>
      <div className="dashed flex border-t">
        <button type="button" className="flex min-h-12 flex-1 items-center gap-2 text-[15px] font-bold text-(--highlight)" onClick={onClose}>
          <Plus className="size-4" strokeWidth={3} /> Add more items
        </button>
      </div>
      <label className="dashed flex min-h-12 items-center gap-3 border-t py-2" data-part="notes">
        <NotebookPen className="size-[18px] shrink-0 text-muted-foreground" aria-hidden />
        <input
          value={notes}
          onChange={(e) => onNotes(e.target.value)}
          maxLength={200}
          placeholder="Add a note for us, like no ice"
          aria-label="Note for us (optional)"
          className="min-w-0 flex-1 bg-transparent text-[15px] outline-none placeholder:text-muted-foreground"
          data-testid="guest-notes"
        />
      </label>
    </section>
  );
}
