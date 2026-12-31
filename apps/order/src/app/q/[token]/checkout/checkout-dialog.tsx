"use client";

import type { ComponentProps } from "react";
import { useArrived } from "@/lib/later";
import { Dialog, DialogContent } from "@kg/ui/dialog";
import { Checkout, PAGE } from "./checkout";

/** The checkout over the menu. In a file of its own: the menu fetches it after it has opened (lib/later.ts). */
export function CheckoutDialog({
  open,
  onOpenChange,
  ...checkout
}: { open: boolean; onOpenChange: (open: boolean) => void } & ComponentProps<typeof Checkout>) {
  const shown = useArrived() && open;
  return (
    <Dialog open={shown} onOpenChange={onOpenChange}>
      <DialogContent className={PAGE} showCloseButton={false}>
        {shown && <Checkout {...checkout} />}
      </DialogContent>
    </Dialog>
  );
}
