"use client";

import { BookOpen } from "lucide-react";
import { cn } from "cn";

/** The floating MENU button, over the cart bar when there is one. Opens the sheet to jump between categories. */
/** `barLine`: a line shows over the cart bar (the spend target), so the button sits higher still. */
export function MenuButton({ raised, barLine = false, onOpen }: { raised: boolean; barLine?: boolean; onOpen: () => void }) {
  return (
    <button
      type="button"
      className={cn(
        "press fixed right-4 z-30 flex h-12 items-center gap-2 rounded-2xl bg-[#2b2722] px-4 font-display text-[15px] font-extrabold tracking-wide shadow-xl shadow-black/60 ring-1 ring-white/10 transition-[bottom] duration-300 min-[600px]:right-[calc(50vw-17rem)]",
        !raised
          ? "bottom-[calc(1.25rem+env(safe-area-inset-bottom))]"
          : barLine
            ? "bottom-[calc(8.5rem+env(safe-area-inset-bottom))]"
            : "bottom-[calc(5.75rem+env(safe-area-inset-bottom))]",
      )}
      onClick={onOpen}
      data-testid="guest-menu-button"
    >
      <BookOpen className="size-[18px] text-(--highlight)" /> MENU
    </button>
  );
}
