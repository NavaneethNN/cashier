"use client";

import Image from "next/image";
import type { ReactNode } from "react";
import { Armchair } from "lucide-react";
import { cn } from "cn";
import badge from "@/app/icon.png";
import { GoldLine } from "@/components/category-icon";

/** The top of the menu: the KG badge, the screen and the show line, the guest's orders, and Veg mode when the menu has both kinds. */
export function MenuHeader({
  screen,
  line,
  orders,
  vegMode,
}: {
  screen: string;
  line: string;
  orders: ReactNode;
  vegMode: { on: boolean; onChange: (on: boolean) => void } | null;
}) {
  return (
    <>
      <GoldLine />
      <header className="guest-light flex items-center gap-3 px-4 pt-4 pb-1.5">
        <Image
          src={badge}
          alt="KG Cinemas"
          width={44}
          height={44}
          unoptimized
          priority
          className="size-11 shrink-0 rounded-full ring-1 ring-(--kg-red)/70 ring-offset-2 ring-offset-background"
        />
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-1.5">
            <Armchair className="size-[18px] shrink-0 text-(--highlight)" aria-hidden />
            <span className="font-headline truncate text-lg">{screen}</span>
          </p>
          <p className="truncate text-[13px] text-muted-foreground">KG Cinemas · {line}</p>
        </div>
        {orders}
        {vegMode && <VegMode on={vegMode.on} onChange={vegMode.onChange} />}
      </header>
      <div className="seam mx-4" aria-hidden />
    </>
  );
}

/** Veg mode, as the apps put it by the search: only veg items while it is on. */
function VegMode({ on, onChange }: { on: boolean; onChange: (on: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label="Veg mode: show only veg items"
      onClick={() => onChange(!on)}
      className="flex shrink-0 flex-col items-center gap-1"
      data-testid="guest-veg-mode"
    >
      <span className={cn("text-[10px] leading-[1.1] font-extrabold tracking-wide", on ? "text-green-400" : "text-foreground/80")}>
        VEG
        <br />
        MODE
      </span>
      <span className={cn("relative h-5 w-9 rounded-full transition-colors duration-300", on ? "bg-green-600" : "bg-white/18")}>
        <span className={cn("absolute top-0.5 left-0.5 size-4 rounded-full bg-foreground transition-transform duration-300", on && "translate-x-4")} />
      </span>
    </button>
  );
}
