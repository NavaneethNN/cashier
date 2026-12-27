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

/** The menu: search, veg or non-veg, a button per category, and each item with its photo and sizes. */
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
        (i) => (filter === "all" || i.isVeg === (filter === "veg")) && (!query || [i.name, i.description ?? "", c.name, ...i.sizes.map((s) => s.name)].some((t) => t.toLowerCase().includes(query))),
      ),
    }))
    .filter((c) => c.items.length > 0);
  const chip = "h-10 shrink-0 rounded-full border bg-card px-4 text-sm font-medium";
  return (
    <div className="space-y-5">
      <div className="sticky top-0 z-30 -mx-4 space-y-2 border-b bg-background/95 px-4 py-2 backdrop-blur">
        {items.length > 6 && (
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <Input type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder="Search the menu" aria-label="Search the menu" className="h-11 pl-9 text-base" data-testid="guest-search" />
          </div>
        )}
        {(shown.length > 1 || mixed) && (
          <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1">
            {mixed &&
              FILTERS.filter((f) => f.key !== "all").map((f) => (
                <button
                  key={f.key}
                  type="button"
                  aria-pressed={filter === f.key}
                  onClick={() => setFilter(filter === f.key ? "all" : f.key)}
                  className={cn(chip, "flex items-center gap-2", filter === f.key && "border-primary bg-primary/10")}
                  data-testid={`guest-filter-${f.key}`}
                >
                  <VegMark veg={f.key === "veg"} /> {f.label}
                </button>
              ))}
            {shown.length > 1 &&
              shown.map((c) => (
                <button key={c.id} type="button" className={chip} onClick={() => document.getElementById(`c-${c.id}`)?.scrollIntoView({ behavior: "smooth", block: "start" })} data-testid={`guest-category-${c.name}`}>
                  {c.name}
                </button>
              ))}
          </div>
        )}
      </div>

      {shown.length === 0 && (
        <p className="rounded-2xl border border-dashed p-8 text-center text-sm text-muted-foreground" data-testid="guest-nothing-found">
          Nothing found.{" "}
          <button
            type="button"
            className="font-medium underline underline-offset-2"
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
        <section key={c.id} id={`c-${c.id}`} className="scroll-mt-32 space-y-2">
          <h2 className="text-lg font-semibold">{c.name}</h2>
          <ul className="divide-y rounded-2xl border bg-card">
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
    <span className={cn("flex size-4 shrink-0 items-center justify-center rounded-sm border-2 bg-white", veg ? "border-green-600" : "border-red-600", className)} role="img" aria-label={veg ? "Veg" : "Non-veg"}>
      <span className={cn("size-1.5 rounded-full", veg ? "bg-green-600" : "bg-red-600")} />
    </span>
  );
}

function Item({ item: i, cart, onChange }: { item: GuestMenuItem; cart: CartLine[]; onChange: (cart: CartLine[]) => void }) {
  return (
    <li className={cn("grid gap-3 p-3", !i.isAvailable && "opacity-50")} data-testid={`guest-item-${i.name}`}>
      <div className="flex items-center gap-3">
        {i.photoId && (
          // Already small, and served from this site: next/image would only add a step.
          // eslint-disable-next-line @next/next/no-img-element
          <img src={`/api/photo/${i.photoId}`} alt="" loading="lazy" className="size-20 shrink-0 rounded-xl object-cover" />
        )}
        <div className="min-w-0 flex-1">
          <p className="flex items-start gap-2 font-medium">
            <VegMark veg={i.isVeg} className="mt-1" /> <span className="min-w-0">{i.name}</span>
          </p>
          {i.description && <p className="text-xs text-muted-foreground">{i.description}</p>}
          {(!i.isAvailable || i.sizes.length === 0) && <p className="text-sm tabular-nums">{i.isAvailable ? formatRupees(i.pricePaise) : "Sold out"}</p>}
        </div>
        {i.isAvailable && i.sizes.length === 0 && <Stepper name={i.name} id={lineKey({ itemId: i.id })} cart={cart} onChange={onChange} />}
      </div>
      {i.isAvailable && i.sizes.length > 0 && (
        <ul className="grid gap-2">
          {i.sizes.map((s) => (
            <li key={s.id} className="flex items-center gap-3 rounded-xl bg-muted/50 py-1.5 pr-1.5 pl-3">
              <span className="min-w-0 flex-1 text-sm">
                {s.name} <span className="font-medium tabular-nums">{formatRupees(s.pricePaise)}</span>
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
      <Button variant="outline" size="lg" className="bg-card" aria-label={`Add ${name}`} onClick={() => onChange(setQuantity(cart, id, 1))} data-testid={`guest-add-${name}`}>
        Add
      </Button>
    );
  }
  return (
    <div className="flex items-center gap-2">
      <Button variant="outline" size="icon-lg" className="bg-card" aria-label={`One less ${name}`} onClick={() => onChange(setQuantity(cart, id, q - 1))}>
        <Minus />
      </Button>
      <span className="w-6 text-center font-semibold tabular-nums">{q}</span>
      <Button variant="outline" size="icon-lg" className="bg-card" aria-label={`One more ${name}`} onClick={() => onChange(setQuantity(cart, id, q + 1))}>
        <Plus />
      </Button>
    </div>
  );
}
