"use client";

import { type CSSProperties, type MouseEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { Minus, Plus, ShoppingBag, X } from "lucide-react";
import { cn } from "cn";
import { formatRupeesShort } from "@kg/core/cash";
import { type CartLine, quantityOf, setQuantity } from "@kg/qr/cart";
import type { GuestMenuItem } from "@kg/qr/orders";
import { lineKey } from "@kg/qr/pricing";
import { DialogDescription, DialogTitle } from "@kg/ui/dialog";
import { CategoryArt } from "@/components/category-icon";
import { Roll } from "@/components/roll";
import { SheetFooter } from "@/components/sheet";
import { type Feel, welcome } from "@/lib/motion";
import type { Place } from "./upsell-offer";

/** The new cart, how the page should answer the tap that made it, and where on the page it was made (for a suggestion under it). */
export type ChangeCart = (cart: CartLine[], feel: Feel, place?: Place) => void;
/** Opens an item's sheet: its big photo, all of its description and its sizes. */
export type OpenItem = (item: GuestMenuItem) => void;

export function VegMark({ veg, className }: { veg: boolean; className?: string }) {
  return (
    // The usual veg (dot) and non-veg (triangle) marks, on the dark page instead of a white square.
    <span
      className={cn(
        "flex size-4 shrink-0 items-center justify-center rounded-[3px] border-[1.5px] bg-background",
        veg ? "border-green-500" : "border-red-500",
        className,
      )}
      role="img"
      aria-label={veg ? "Veg" : "Non-veg"}
    >
      {veg ? (
        <span className="size-2 rounded-full bg-green-500" />
      ) : (
        <span className="size-0 border-x-[4.5px] border-b-[7.5px] border-x-transparent border-b-red-500" />
      )}
    </span>
  );
}

/** How many of an item are in the order, over all its sizes. */
export const countOf = (cart: CartLine[], itemId: string) => cart.reduce((n, l) => (l.itemId === itemId ? n + l.quantity : n), 0);

export const photoUrl = (id: string) => `/api/photo/${id}`;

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

/**
 * The button under an item's photo. An item in sizes opens its sheet to choose ("Customisable" says so);
 * a sold-out one says so instead.
 */
function ItemAction({ item: i, cart, onChange, onOpen }: { item: GuestMenuItem; cart: CartLine[]; onChange: ChangeCart; onOpen: OpenItem }) {
  if (!i.isAvailable)
    return (
      <span className="raised flex h-10 w-[6.75rem] items-center justify-center rounded-xl text-[13px] font-bold tracking-wide text-muted-foreground uppercase">
        Sold out
      </span>
    );
  if (i.sizes.length === 0) return <AddButton name={i.name} id={lineKey({ itemId: i.id })} cart={cart} onChange={onChange} />;
  const n = countOf(cart, i.id);
  return (
    <button
      type="button"
      className={cn(
        "press font-display relative h-10 w-[6.75rem] rounded-xl text-[15px] font-extrabold tracking-wide shadow-lg shadow-black/50",
        n > 0 ? "gold" : "raised text-(--highlight)",
      )}
      aria-label={n > 0 ? `${i.name}, ${n} in your order. Choose sizes` : `Add ${i.name}, choose a size`}
      onClick={() => onOpen(i)}
      data-testid={`guest-add-${i.name}`}
    >
      {n > 0 ? <span className="pop inline-block tabular-nums">{n} added</span> : "ADD"}
      {n === 0 && <Plus className="absolute top-1 right-1.5 size-3.5" strokeWidth={3} aria-hidden />}
    </button>
  );
}

function Price({ item: i }: { item: GuestMenuItem }) {
  return (
    <span className="font-display font-semibold tabular-nums">
      {i.sizes.length > 1 && <span className="mr-1 text-[13px] font-medium text-muted-foreground">from</span>}
      {formatRupeesShort(i.pricePaise)}
    </span>
  );
}

/**
 * One item in the menu: what it is on the left, its photo on the right with ADD sitting on the photo's edge.
 * Without a photo, ADD stands alone on the right. Tapping the photo or the name opens the item's sheet.
 * `category`: shown in search results. `below`: a suggestion for what was just added, under the row.
 */
export function ItemRow({
  item: i,
  category,
  cart,
  onChange,
  onOpen,
  below,
}: {
  item: GuestMenuItem;
  category?: string;
  cart: CartLine[];
  onChange: ChangeCart;
  onOpen: OpenItem;
  below?: ReactNode;
}) {
  const [more, setMore] = useState(false);
  const open = (e: MouseEvent) => {
    e.preventDefault();
    onOpen(i);
  };
  return (
    <>
      <li className={cn("dashed flex gap-4 border-b py-6 last:border-b-0", below && "border-b-0 pb-1")} data-testid={`guest-item-${i.name}`} data-item>
        <div className={cn("min-w-0 flex-1", !i.isAvailable && "opacity-55")}>
          <div className="flex items-center gap-2">
            <VegMark veg={i.isVeg} />
            {category && <span className="truncate text-[13px] font-medium text-muted-foreground">{category}</span>}
          </div>
          <button type="button" className="mt-1.5 block text-left" onClick={open}>
            <h3 className="font-display text-[17px] leading-snug font-bold text-balance" data-name>
              {i.name}
            </h3>
          </button>
          <p className="mt-1">
            <Price item={i} />
          </p>
          {i.description && <p className={cn("mt-2 text-sm leading-normal text-muted-foreground", !more && "line-clamp-2")}>{i.description}</p>}
          {i.description && i.description.length > 70 && !more && (
            <button type="button" className="h-8 text-sm font-bold text-foreground/85" onClick={() => setMore(true)}>
              more
            </button>
          )}
        </div>
        <div className={cn("flex shrink-0 flex-col items-center", i.photoId ? "w-[9.25rem]" : "w-[6.75rem] justify-center")}>
          {i.photoId && (
            <button type="button" className="press block w-full" onClick={open} aria-label={`More about ${i.name}`}>
              {/* Already small, and served from this site: next/image would only add a step. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={photoUrl(i.photoId)}
                alt=""
                loading="lazy"
                className={cn("dim aspect-[37/35] w-full rounded-2xl bg-muted object-cover", !i.isAvailable && "opacity-50 grayscale")}
              />
            </button>
          )}
          <div className={cn("relative", i.photoId && "-mt-5")}>
            <ItemAction item={i} cart={cart} onChange={onChange} onOpen={onOpen} />
          </div>
          {i.sizes.length > 0 && i.isAvailable && <span className="mt-1.5 text-xs text-muted-foreground">Customisable</span>}
        </div>
      </li>
      {/* Its own row, so the flight of what is added next still starts at the item's photo. */}
      {below && <li className="dashed border-b pb-5 last:border-b-0">{below}</li>}
    </>
  );
}

/** A big card for the rail of quick picks: the price over the photo (or the category's art), ADD under it. */
export function PickCard({
  item: i,
  category,
  cart,
  onChange,
  onOpen,
}: {
  item: GuestMenuItem;
  category: string;
  cart: CartLine[];
  onChange: ChangeCart;
  onOpen: OpenItem;
}) {
  return (
    <li className="w-[10.5rem] shrink-0" data-item data-testid={`guest-pick-card-${i.name}`}>
      <button type="button" className="press relative block w-full overflow-hidden rounded-2xl" onClick={() => onOpen(i)} aria-label={`More about ${i.name}`}>
        {i.photoId ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={photoUrl(i.photoId)} alt="" loading="lazy" className="dim aspect-[4/4.3] w-full bg-muted object-cover" />
        ) : (
          <CategoryArt name={category} className="aspect-[4/4.3] w-full" icon="size-14 -translate-y-3" />
        )}
        <span className="photo-shade absolute inset-0" aria-hidden />
        <span className="absolute top-2.5 left-2.5 rounded-md bg-background/85 p-1 backdrop-blur-sm">
          <VegMark veg={i.isVeg} />
        </span>
        <span className="font-display absolute bottom-2.5 left-3 text-left leading-none">
          {i.sizes.length > 1 && <span className="block text-[11px] font-bold tracking-wider text-foreground/75 uppercase">from</span>}
          <span className="text-[1.375rem] font-extrabold tracking-tight tabular-nums">{formatRupeesShort(i.pricePaise)}</span>
        </span>
      </button>
      <button type="button" className="mt-2.5 block w-full text-left" onClick={() => onOpen(i)}>
        <span className="font-display block truncate text-[15px] leading-snug font-bold">{i.name}</span>
        <span className="block truncate text-[13px] text-muted-foreground">{category}</span>
      </button>
      <div className="mt-2">
        <ItemAction item={i} cart={cart} onChange={onChange} onOpen={onOpen} />
      </div>
    </li>
  );
}

/**
 * An item's own sheet: the big photo, the whole description, and ADD (or a line with ADD for each size).
 * What is added shows at once in the cart bar behind it.
 */
export function ItemSheet({
  item: i,
  category,
  cart,
  onChange,
  onClose,
  below,
}: {
  item: GuestMenuItem;
  category: string;
  cart: CartLine[];
  onChange: ChangeCart;
  onClose: () => void;
  /** A suggestion for what was just added in the sheet. */
  below?: ReactNode;
}) {
  /** Where an added size lands: the Done button, since the cart bar is behind the sheet. */
  const slot = useRef<HTMLSpanElement>(null);
  /** Something went in while the sheet was open: the cart bar takes it in once the sheet has gone. */
  const added = useRef(false);
  useEffect(() => () => void (added.current && welcome()), []);
  const change: ChangeCart = (next, feel) => {
    if (feel.kind !== "less") added.current = true;
    // An item in sizes has a Done button to land in; one without only fills its ADD with gold.
    onChange(next, feel.kind !== "new" ? feel : i.sizes.length > 0 ? { ...feel, to: () => slot.current } : { kind: "more" });
  };
  const n = countOf(cart, i.id);
  const total = cart.reduce((sum, l) => {
    if (l.itemId !== i.id) return sum;
    const price = l.sizeId ? i.sizes.find((s) => s.id === l.sizeId)?.pricePaise : i.pricePaise;
    return sum + (price ?? 0) * l.quantity;
  }, 0);
  return (
    <>
      <div className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain" data-item>
        {i.photoId ? (
          <div className="relative">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={photoUrl(i.photoId)} alt="" className={cn("dim aspect-[4/3] w-full bg-muted object-cover", !i.isAvailable && "grayscale")} />
            <span className="absolute inset-x-0 bottom-0 h-16 bg-linear-to-t from-popover to-transparent" aria-hidden />
          </div>
        ) : (
          <CategoryArt name={category} className="h-40 w-full" icon="size-16" />
        )}
        <button
          type="button"
          className="absolute top-3 right-3 flex size-10 items-center justify-center rounded-full bg-background/80 backdrop-blur-md"
          aria-label="Close"
          onClick={onClose}
          data-testid="guest-item-close"
        >
          <X className="size-5" />
        </button>
        <div className="px-5 pt-3 pb-5">
          <div className="flex items-center gap-2">
            <VegMark veg={i.isVeg} />
            <span className="text-[13px] font-medium text-muted-foreground">{category}</span>
          </div>
          <DialogTitle className="font-headline mt-2 text-2xl">{i.name}</DialogTitle>
          <DialogDescription className="mt-2 text-[15px] leading-relaxed text-muted-foreground">
            {i.description || (i.isAvailable ? (i.sizes.length > 0 ? "Comes in more than one size." : "Brought to your seat.") : "Sold out for now.")}
          </DialogDescription>
          {i.sizes.length > 0 && i.isAvailable && (
            <div className="mt-5">
              <p className="caps">Choose a size</p>
              <ul className="mt-2 divide-y divide-white/8 rounded-2xl bg-white/4 px-4">
                {i.sizes.map((s) => (
                  <li key={s.id} className="flex items-center gap-3 py-3">
                    <span className="min-w-0 flex-1">
                      <span className="font-display block font-bold">{s.name}</span>
                      <span className="block text-sm text-muted-foreground tabular-nums">{formatRupeesShort(s.pricePaise)}</span>
                    </span>
                    <AddButton name={`${i.name} ${s.name}`} id={lineKey({ itemId: i.id, sizeId: s.id })} cart={cart} onChange={change} />
                  </li>
                ))}
              </ul>
            </div>
          )}
          {below}
        </div>
      </div>
      <SheetFooter>
        {!i.isAvailable ? (
          <p className="py-3 text-center font-semibold text-muted-foreground">Sold out for now</p>
        ) : i.sizes.length > 0 ? (
          <button
            type="button"
            className={cn(
              "press font-display relative flex h-14 w-full items-center gap-3 overflow-hidden rounded-2xl px-2.5 text-[17px] font-bold tabular-nums transition-colors duration-300",
              n > 0 ? "gold" : "raised text-muted-foreground",
            )}
            onClick={onClose}
            data-testid="guest-item-done"
          >
            <span className="order-light" data-order-light aria-hidden />
            <span ref={slot} className={cn("flex size-9 shrink-0 items-center justify-center rounded-full", n > 0 ? "bg-black/12" : "bg-white/6")} aria-hidden>
              <ShoppingBag className="size-[18px]" />
            </span>
            {n > 0 ? (
              <>
                <span className="min-w-0 flex-1 text-left leading-tight">
                  <Roll value={n} text={(x) => `${x} added`} className="text-base font-extrabold" />
                  <Roll value={total} text={formatRupeesShort} className="text-[13px] font-semibold opacity-75" />
                </span>
                <span className="pr-2 font-extrabold">Done</span>
              </>
            ) : (
              <span className="min-w-0 flex-1 pr-11 text-center">Pick a size above</span>
            )}
          </button>
        ) : (
          <div className="flex items-center gap-4">
            <span className="font-display min-w-0 flex-1 text-xl font-extrabold tabular-nums">{formatRupeesShort(i.pricePaise)}</span>
            <AddButton name={i.name} id={lineKey({ itemId: i.id })} cart={cart} onChange={change} wide />
          </div>
        )}
      </SheetFooter>
    </>
  );
}
