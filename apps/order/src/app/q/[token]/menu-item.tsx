"use client";

import { type CSSProperties, useState } from "react";
import { Minus, Plus } from "lucide-react";
import { cn } from "cn";
import { formatRupeesShort } from "@kg/core/cash";
import { type CartLine, quantityOf, setQuantity } from "@kg/qr/cart";
import type { GuestMenuItem } from "@kg/qr/orders";
import { lineKey } from "@kg/qr/pricing";
import { Button } from "@kg/ui/button";
import { Roll } from "@/components/roll";
import type { Feel } from "@/lib/motion";

/** The new cart, and how the page should answer the tap that made it. */
export type ChangeCart = (cart: CartLine[], feel: Feel) => void;

export function VegMark({ veg, className }: { veg: boolean; className?: string }) {
  return (
    // The usual veg and non-veg marks, on the dark page instead of a white square.
    <span
      className={cn(
        "flex size-4 shrink-0 items-center justify-center rounded-sm border-2 bg-background",
        veg ? "border-green-500" : "border-red-500",
        className,
      )}
      role="img"
      aria-label={veg ? "Veg" : "Non-veg"}
    >
      <span className={cn("size-1.5 rounded-full", veg ? "bg-green-500" : "bg-red-500")} />
    </span>
  );
}

/**
 * One item. Its name has a line of its own, so it doesn't break: beside the photo, or across the whole row
 * when there is none ("Signature Paneer Loaded Nachos" then fits a 320 px phone). `category`: in search results.
 */
export function Item({ item: i, category, cart, onChange }: { item: GuestMenuItem; category?: string; cart: CartLine[]; onChange: ChangeCart }) {
  const sizes = i.isAvailable ? i.sizes : [];
  const action = !i.isAvailable ? (
    <span className="flex h-11 w-28 items-center justify-center rounded-full bg-muted text-sm font-semibold text-muted-foreground">Sold out</span>
  ) : sizes.length === 0 ? (
    <Stepper name={i.name} id={lineKey({ itemId: i.id })} cart={cart} onChange={onChange} />
  ) : null;
  const name = (
    <h3 className="font-display text-[17px] leading-snug font-semibold text-balance min-[360px]:text-lg" data-name>
      {i.name}
    </h3>
  );
  const price = i.sizes.length === 0 && <span className="font-medium text-foreground/85 tabular-nums">{formatRupeesShort(i.pricePaise)}</span>;
  const about = [category, i.description].filter(Boolean).join(" · ");
  return (
    <li className="reveal border-t border-white/8 py-4 first:border-t-0 md:nth-2:border-t-0" data-testid={`guest-item-${i.name}`} data-item>
      {i.photoId ? (
        <div className="flex gap-3 py-2 min-[360px]:gap-4">
          <div className={cn("min-w-0 flex-1 self-center", !i.isAvailable && "opacity-55")}>
            <VegMark veg={i.isVeg} className="mb-2" />
            {name}
            {price && <p className="mt-0.5">{price}</p>}
            {about && <p className="mt-1.5 line-clamp-2 text-sm leading-normal text-muted-foreground">{about}</p>}
          </div>
          <div className="flex w-28 shrink-0 flex-col items-center justify-center">
            {/* Already small, and served from this site: next/image would only add a step. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={`/api/photo/${i.photoId}`}
              alt=""
              loading="lazy"
              className={cn(
                "size-28 rounded-3xl bg-muted object-cover brightness-90 outline-1 -outline-offset-1 outline-white/10",
                !i.isAvailable && "opacity-50 grayscale",
              )}
            />
            {action && <div className="relative -mt-6">{action}</div>}
          </div>
        </div>
      ) : (
        <>
          <div className={cn(!i.isAvailable && "opacity-55")}>{name}</div>
          <div className="flex items-center gap-2.5">
            <VegMark veg={i.isVeg} />
            {price}
            <span className="min-w-0 flex-1 truncate text-sm text-muted-foreground">{about}</span>
            {action}
          </div>
        </>
      )}
      {sizes.length > 0 && (
        <ul className="mt-3 grid gap-1 rounded-3xl bg-white/5 p-2">
          {sizes.map((s) => (
            <li key={s.id} className="flex items-center gap-3 pl-3">
              <span className="min-w-0 flex-1 font-medium">{s.name}</span>
              <span className="font-medium text-foreground/85 tabular-nums">{formatRupeesShort(s.pricePaise)}</span>
              <Stepper name={`${i.name} ${s.name}`} id={lineKey({ itemId: i.id, sizeId: s.id })} cart={cart} onChange={onChange} />
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

function Stepper({ name, id, cart, onChange }: { name: string; id: string; cart: CartLine[]; onChange: ChangeCart }) {
  const q = quantityOf(cart, id);
  /** Where Add was touched: the gold spreads from there. Null for an order that was already on the phone. */
  const [touch, setTouch] = useState<CSSProperties | null>(null);
  const change = (quantity: number, from?: Element) => {
    const next = setQuantity(cart, id, quantity);
    // At a limit nothing changes, so nothing answers.
    if (quantityOf(next, id) === q) return;
    onChange(next, from ? { kind: "new", from } : { kind: quantity > q ? "more" : "less" });
  };
  if (q === 0) {
    return (
      <Button
        variant="secondary"
        className="press font-display h-11 w-28 rounded-full border-white/12 text-base font-semibold shadow-lg shadow-black/40"
        aria-label={`Add ${name}`}
        onClick={(e) => {
          const button = e.currentTarget;
          const at = button.getBoundingClientRect();
          // From the middle when a keyboard or a screen reader pressed it.
          const [x, y] = e.detail === 0 ? [at.width / 2, at.height / 2] : [e.clientX - at.left, e.clientY - at.top];
          setTouch({ "--x": `${x}px`, "--y": `${y}px` } as CSSProperties);
          change(1, button.closest("[data-item]")?.querySelector("img") ?? button);
        }}
        data-testid={`guest-add-${name}`}
      >
        <Plus className="text-(--highlight)" /> Add
      </Button>
    );
  }
  // Same size as Add, so the row doesn't jump when the first one goes in.
  const step =
    "press relative h-11 w-10 rounded-full text-primary-foreground hover:bg-black/8 hover:text-primary-foreground active:bg-black/12 dark:hover:bg-black/8";
  return (
    <div className="relative flex h-11 w-28 items-center justify-between rounded-full bg-secondary text-primary-foreground shadow-lg shadow-black/40">
      <span className="fill gold" data-touched={touch ? "" : undefined} style={touch ?? undefined} aria-hidden />
      <Button variant="ghost" className={step} aria-label={`One less ${name}`} onClick={() => change(q - 1)}>
        <Minus />
      </Button>
      <Roll value={q} className="font-display relative min-w-6 text-center text-[17px] font-semibold" />
      <Button variant="ghost" className={step} aria-label={`One more ${name}`} onClick={() => change(q + 1)}>
        <Plus />
      </Button>
    </div>
  );
}
