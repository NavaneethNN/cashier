"use client";

import type { ReactNode } from "react";
import { cn } from "cn";
import { SHEET } from "@/components/sheet";
import { useArrived } from "@/lib/later";
import type { CartLine } from "@kg/qr/cart";
import type { GuestMenu, GuestMenuItem } from "@kg/qr/orders";
import { Dialog, DialogContent } from "@kg/ui/dialog";
import { QuickPick } from "../quick-pick";
import { ItemSheet } from "./item-sheet";
import type { ChangeCart } from "./types";

/*
 * The menu's sheets that open on a tap. In a file of their own: the menu fetches it after it has opened (lib/later.ts).
 */

export { JumpSheet, SortSheet } from "./sheets";

/** "Pick for me". */
export function PickDialog({
  open,
  onClose,
  menu,
  cart,
  onAdd,
}: {
  open: boolean;
  onClose: () => void;
  menu: GuestMenu;
  cart: CartLine[];
  onAdd: (next: CartLine[]) => void;
}) {
  const shown = useArrived() && open;
  return (
    <Dialog open={shown} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className={SHEET} showCloseButton={false}>
        {shown && <QuickPick menu={menu} cart={cart} onAdd={onAdd} onClose={onClose} />}
      </DialogContent>
    </Dialog>
  );
}

/** An item's own sheet, for the item tapped (null: closed). */
export function ItemDialog({
  item,
  onClose,
  category,
  cart,
  onChange,
  below,
}: {
  item: GuestMenuItem | null;
  onClose: () => void;
  category: string;
  cart: CartLine[];
  onChange: ChangeCart;
  below: ReactNode;
}) {
  const shown = useArrived() ? item : null;
  return (
    <Dialog open={shown !== null} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className={cn(SHEET, "max-h-[90dvh]")} showCloseButton={false}>
        {shown && <ItemSheet item={shown} category={category} cart={cart} onChange={onChange} onClose={onClose} below={below} />}
      </DialogContent>
    </Dialog>
  );
}
