"use client";

import { X } from "lucide-react";
import { cn } from "cn";
import { SHEET } from "@/components/sheet";
import { CategoryIcon } from "@/components/category-icon";
import { type Sort, SORTS } from "@/lib/menu-layout";
import { useArrived } from "@/lib/later";
import { countOf } from "@/lib/menu-items";
import type { CartLine } from "@kg/qr/cart";
import type { GuestMenu } from "@kg/qr/orders";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@kg/ui/dialog";
import type { Category } from "./types";

/** The Sort sheet: the office's order, or by price. */
export function SortSheet({ open, onClose, sort, onSort }: { open: boolean; onClose: () => void; sort: Sort; onSort: (sort: Sort) => void }) {
  const shown = useArrived() && open;
  return (
    <Dialog open={shown} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className={SHEET} showCloseButton={false}>
        <SheetTitle title="Sort by" onClose={onClose} />
        <ul className="px-3 pb-[max(1rem,env(safe-area-inset-bottom))]" role="radiogroup">
          {SORTS.map((s) => (
            <li key={s.key}>
              <button
                type="button"
                role="radio"
                aria-checked={sort === s.key}
                className="flex min-h-14 w-full items-center gap-3 rounded-xl px-3 text-left text-base font-semibold"
                onClick={() => {
                  onSort(s.key);
                  onClose();
                }}
                data-testid={`guest-sort-${s.key}`}
              >
                <span className="flex-1">{s.label}</span>
                <span className={cn("flex size-6 items-center justify-center rounded-full border-2", sort === s.key ? "border-primary" : "border-white/25")}>
                  {sort === s.key && <span className="size-3 rounded-full bg-primary" />}
                </span>
              </button>
            </li>
          ))}
        </ul>
      </DialogContent>
    </Dialog>
  );
}

/** The Menu button's sheet: every category, with how many of it are in the order, to jump to. */
export function JumpSheet({
  open,
  onClose,
  menu,
  cart,
  onJump,
}: {
  open: boolean;
  onClose: () => void;
  menu: GuestMenu;
  cart: CartLine[];
  onJump: (c: Category) => void;
}) {
  const shown = useArrived() && open;
  return (
    <Dialog open={shown} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className={SHEET} showCloseButton={false}>
        <SheetTitle title="Menu" onClose={onClose} />
        <ul className="min-h-0 overflow-y-auto px-3 pb-[max(1rem,env(safe-area-inset-bottom))]" data-testid="guest-menu-sheet">
          {menu.map((c) => {
            const n = c.items.reduce((sum, i) => sum + countOf(cart, i.id), 0);
            return (
              <li key={c.id}>
                <button
                  type="button"
                  className="flex min-h-13 w-full items-center gap-3 rounded-xl px-3 text-left"
                  onClick={() => onJump(c)}
                  data-testid={`guest-jump-${c.name}`}
                >
                  <CategoryIcon name={c.name} className="size-5 shrink-0" />
                  <span className="font-display min-w-0 flex-1 truncate text-base font-bold">{c.name}</span>
                  {n > 0 && <span className="rounded-full bg-primary/20 px-2 py-0.5 text-xs font-bold text-(--highlight) tabular-nums">{n} added</span>}
                  <span className="w-6 text-right text-sm text-muted-foreground tabular-nums">{c.items.length}</span>
                </button>
              </li>
            );
          })}
        </ul>
      </DialogContent>
    </Dialog>
  );
}

export function SheetTitle({ title, onClose }: { title: string; onClose: () => void }) {
  return (
    <div className="flex items-center gap-3 px-5 pt-5 pb-2">
      <DialogTitle className="font-headline min-w-0 flex-1 text-xl">{title}</DialogTitle>
      <DialogDescription className="sr-only">{title}</DialogDescription>
      <button type="button" className="-mr-2 flex size-10 items-center justify-center rounded-full bg-white/7" aria-label="Close" onClick={onClose}>
        <X className="size-5" />
      </button>
    </div>
  );
}
