"use client";

import { type CSSProperties, useState } from "react";
import { Minus, Plus } from "lucide-react";
import { cn } from "cn";
import { Roll } from "@/components/roll";
import { type CartLine, quantityOf, setQuantity } from "@kg/qr/cart";
import type { ChangeCart } from "./types";

/**
 * ADD, and once something is in the order its count with − and +. Raised dark with gold letters, so a long list
 * doesn't glow; it fills with gold from where it was touched when the first one goes in.
 * `wide`: the bigger one in an item's sheet.
 */
export function AddButton({ name, id, cart, onChange, wide }: { name: string; id: string; cart: CartLine[]; onChange: ChangeCart; wide?: boolean }) {
  const q = quantityOf(cart, id);
  /** Where ADD was touched: the gold spreads from there. Null for an order that was already on the phone. */
  const [touch, setTouch] = useState<CSSProperties | null>(null);
  const change = (quantity: number, from?: Element) => {
    const next = setQuantity(cart, id, quantity);
    // At a limit nothing changes, so nothing answers.
    if (quantityOf(next, id) === q) return;
    onChange(next, from ? { kind: "new", from } : { kind: quantity > q ? "more" : "less" });
  };
  const size = wide ? "h-12 w-36 text-base" : "h-10 w-[6.75rem] text-[15px]";
  if (q === 0) {
    return (
      <button
        type="button"
        className={cn("raised press font-display relative rounded-xl font-extrabold tracking-wide text-(--highlight) shadow-lg shadow-black/50", size)}
        aria-label={`Add ${name}`}
        onClick={(e) => {
          const button = e.currentTarget;
          const at = button.getBoundingClientRect();
          // From the middle when a keyboard or a screen reader pressed it.
          const [x, y] = e.detail === 0 ? [at.width / 2, at.height / 2] : [e.clientX - at.left, e.clientY - at.top];
          setTouch({ "--x": `${x}px`, "--y": `${y}px` } as CSSProperties);
          change(1, button.closest("[data-item]")?.querySelector("img, [data-art]") ?? button);
        }}
        data-testid={`guest-add-${name}`}
      >
        ADD
        <Plus className="absolute top-1 right-1.5 size-3.5" strokeWidth={3} aria-hidden />
      </button>
    );
  }
  const step = "press relative flex h-full w-10 items-center justify-center rounded-xl active:bg-black/10";
  return (
    <div className={cn("relative flex items-center justify-between rounded-xl text-primary-foreground shadow-lg shadow-black/50", size, !touch && "gold")}>
      <span className="fill gold" data-touched={touch ? "" : undefined} style={touch ?? undefined} aria-hidden />
      <button type="button" className={step} aria-label={`One less ${name}`} onClick={() => change(q - 1)} data-testid={`guest-less-${name}`}>
        <Minus className="size-4" strokeWidth={3} />
      </button>
      <Roll value={q} className="font-display relative min-w-6 text-center text-[17px] font-extrabold" />
      <button type="button" className={step} aria-label={`One more ${name}`} onClick={() => change(q + 1)} data-testid={`guest-more-${name}`}>
        <Plus className="size-4" strokeWidth={3} />
      </button>
    </div>
  );
}
