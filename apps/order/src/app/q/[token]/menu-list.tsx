"use client";

import { useDeferredValue, useState } from "react";
import { Minus, Plus, Search } from "lucide-react";
import { cn } from "cn";
import { formatRupees } from "@kg/core/cash";
import { type CartLine, quantityOf, setQuantity } from "@kg/qr/cart";
import type { GuestMenu, GuestMenuItem } from "@kg/qr/orders";
import { lineKey } from "@kg/qr/pricing";
import { Button } from "@kg/ui/button";
import { Input } from "@kg/ui/input";

const FILTERS = [
  { key: "all", label: "All" },
  { key: "veg", label: "Veg" },
  { key: "nonveg", label: "Non-veg" },
] as const;

/**
 * The menu: search, veg or non-veg, a button per category, and each item with its photo and sizes.
 * Dark and low-glare (guest-theme.css). Where later ideas go (numbers from the QR ideas verdicts):
 * - above the categories, in GuestOrder: most ordered (3), audience-tag order (1), combo sets (6),
 *   "How many of you?" chips (4 + 7), one quick pick (14);
 * - inside each category: item order, with sold-out items last (13);
 * - under an item just added: one "Goes well with" suggestion (5).
 */
export function MenuList({ menu, cart, onChange }: { menu: GuestMenu; cart: CartLine[]; onChange: (cart: CartLine[]) => void }) {
  const [text, setText] = useState("");
  const [filter, setFilter] = useState<(typeof FILTERS)[number]["key"]>("all");
  const query = useDeferredValue(text).trim().toLowerCase();
  const items = menu.flatMap((c) => c.items);
  const mixed = items.some((i) => i.isVeg) && items.some((i) => !i.isVeg);
  const shown = menu
    .map((c) => ({
      ...c,
      items: c.items.filter(
        (i) =>
          (filter === "all" || i.isVeg === (filter === "veg")) &&
          (!query || [i.name, i.description ?? "", c.name, ...i.sizes.map((s) => s.name)].some((t) => t.toLowerCase().includes(query))),
      ),
    }))
    .filter((c) => c.items.length > 0);
  const chip = "h-10 shrink-0 rounded-full border border-border bg-card px-4 text-sm font-medium text-foreground/90 transition-colors active:bg-muted";
  return (
    <div className="space-y-5">
      <div className="sticky top-0 z-30 -mx-4 space-y-2 border-b border-border/60 bg-background/95 px-4 pt-2 pb-2.5 backdrop-blur">
        {items.length > 6 && (
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <Input
              type="search"
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Search the menu"
              aria-label="Search the menu"
              className="h-11 rounded-xl border-border bg-card pl-9 text-base dark:bg-card"
              data-testid="guest-search"
            />
          </div>
        )}
        {(shown.length > 1 || mixed) && (
          <div className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4">
            {mixed &&
              FILTERS.filter((f) => f.key !== "all").map((f) => (
                <button
                  key={f.key}
                  type="button"
                  aria-pressed={filter === f.key}
                  onClick={() => setFilter(filter === f.key ? "all" : f.key)}
                  className={cn(chip, "flex items-center gap-2", filter === f.key && "border-primary/60 bg-primary/15 text-primary")}
                  data-testid={`guest-filter-${f.key}`}
                >
                  <VegMark veg={f.key === "veg"} /> {f.label}
                </button>
              ))}
            {shown.length > 1 &&
              shown.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  className={chip}
                  onClick={() => document.getElementById(`c-${c.id}`)?.scrollIntoView({ behavior: "smooth", block: "start" })}
                  data-testid={`guest-category-${c.name}`}
                >
                  {c.name}
                </button>
              ))}
          </div>
        )}
      </div>

      {shown.length === 0 && (
        <p className="rounded-2xl border border-dashed border-border p-8 text-center text-sm text-muted-foreground" data-testid="guest-nothing-found">
          Nothing found.{" "}
          <button
            type="button"
            className="font-medium text-primary underline underline-offset-2"
            onClick={() => {
              setText("");
              setFilter("all");
            }}
          >
            Show the whole menu
          </button>
        </p>
      )}
      {shown.map((c) => (
        // Room above for the search bar when a category button jumps here.
        <section key={c.id} id={`c-${c.id}`} className="scroll-mt-32 space-y-2.5">
          <h2 className="font-display flex items-baseline justify-between px-1 text-xl font-bold">
            {c.name} <span className="font-sans text-xs font-normal text-muted-foreground tabular-nums">{c.items.length}</span>
          </h2>
          <ul className="divide-y divide-border/70 overflow-hidden rounded-2xl border border-border/70 bg-card">
            {c.items.map((i) => (
              <Item key={i.id} item={i} cart={cart} onChange={onChange} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

function VegMark({ veg, className }: { veg: boolean; className?: string }) {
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

function Item({ item: i, cart, onChange }: { item: GuestMenuItem; cart: CartLine[]; onChange: (cart: CartLine[]) => void }) {
  return (
    <li className={cn("grid gap-3 p-3", !i.isAvailable && "opacity-55")} data-testid={`guest-item-${i.name}`}>
      <div className="flex items-center gap-3">
        {i.photoId && (
          // Already small, and served from this site: next/image would only add a step.
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={`/api/photo/${i.photoId}`}
            alt=""
            loading="lazy"
            className={cn("size-22 shrink-0 rounded-xl bg-muted object-cover", !i.isAvailable && "grayscale")}
          />
        )}
        <div className="min-w-0 flex-1">
          <p className="font-display flex items-start gap-2 text-[17px] leading-snug font-semibold">
            <VegMark veg={i.isVeg} className="mt-[3px]" /> <span className="min-w-0">{i.name}</span>
          </p>
          {i.description && <p className="mt-0.5 line-clamp-2 text-sm leading-snug text-muted-foreground">{i.description}</p>}
          {(!i.isAvailable || i.sizes.length === 0) && (
            <p
              className={cn(
                "mt-1 tabular-nums",
                i.isAvailable ? "font-display text-base font-semibold" : "text-xs font-semibold tracking-wide text-muted-foreground uppercase",
              )}
            >
              {i.isAvailable ? formatRupees(i.pricePaise) : "Sold out"}
            </p>
          )}
        </div>
        {i.isAvailable && i.sizes.length === 0 && <Stepper name={i.name} id={lineKey({ itemId: i.id })} cart={cart} onChange={onChange} />}
      </div>
      {i.isAvailable && i.sizes.length > 0 && (
        <ul className="grid gap-2">
          {i.sizes.map((s) => (
            <li key={s.id} className="flex items-center gap-3 rounded-xl bg-muted/70 py-1.5 pr-1.5 pl-3">
              <span className="min-w-0 flex-1 text-[15px]">
                {s.name} <span className="font-display font-semibold tabular-nums">{formatRupees(s.pricePaise)}</span>
              </span>
              <Stepper name={`${i.name} ${s.name}`} id={lineKey({ itemId: i.id, sizeId: s.id })} cart={cart} onChange={onChange} />
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

function Stepper({ name, id, cart, onChange }: { name: string; id: string; cart: CartLine[]; onChange: (cart: CartLine[]) => void }) {
  const q = quantityOf(cart, id);
  if (q === 0) {
    return (
      <Button
        variant="outline"
        size="lg"
        className="font-display h-11 min-w-20 rounded-full border-primary/50 bg-transparent px-5 text-base font-semibold text-primary hover:bg-primary/10 hover:text-primary dark:border-primary/50 dark:bg-transparent dark:hover:bg-primary/10"
        aria-label={`Add ${name}`}
        onClick={() => onChange(setQuantity(cart, id, 1))}
        data-testid={`guest-add-${name}`}
      >
        <Plus /> Add
      </Button>
    );
  }
  // Same size as Add, so the row doesn't jump when the first one goes in.
  const step = "size-11 rounded-full text-primary hover:bg-primary/20 hover:text-primary dark:hover:bg-primary/20";
  return (
    <div className="flex h-11 items-center rounded-full bg-primary/15 ring-1 ring-primary/40">
      <Button variant="ghost" size="icon-lg" className={step} aria-label={`One less ${name}`} onClick={() => onChange(setQuantity(cart, id, q - 1))}>
        <Minus />
      </Button>
      <span className="font-display w-6 text-center text-[17px] font-semibold text-primary tabular-nums">{q}</span>
      <Button variant="ghost" size="icon-lg" className={step} aria-label={`One more ${name}`} onClick={() => onChange(setQuantity(cart, id, q + 1))}>
        <Plus />
      </Button>
    </div>
  );
}
