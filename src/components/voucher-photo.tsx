"use client";

import { useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "cn";

/** A voucher photo's thumbnail; tap to see it large. Served only to the duty officer, admin and the person who took it. */
export function VoucherPhoto({ photoId, label, className }: { photoId: string; label: string; className?: string }) {
  const [open, setOpen] = useState(false);
  const src = `/api/cash/voucher-photos/${photoId}`;
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={cn("block shrink-0 overflow-hidden rounded-lg border bg-muted", className ?? "size-16")}
        aria-label={`Open the photo: ${label}`}
        data-testid="voucher-photo"
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={src} alt="" loading="lazy" className="size-full object-cover" />
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>Voucher photo</DialogTitle>
            <DialogDescription>{label}</DialogDescription>
          </DialogHeader>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={src} alt={`Voucher photo: ${label}`} className="max-h-[75vh] w-full rounded-lg bg-black object-contain" />
        </DialogContent>
      </Dialog>
    </>
  );
}
