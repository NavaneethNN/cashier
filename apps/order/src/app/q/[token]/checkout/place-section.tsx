"use client";

import { Armchair, ChevronRight, type LucideIcon, Store } from "lucide-react";
import { cn } from "cn";
import type { Delivery } from "@kg/qr/seats";

/**
 * Where the order goes: "To my seat" or "I'll collect" when both are open, then the seat (or the counter) with
 * the way to change it. `when`: the interval line; `film`: the show line.
 */
export function PlaceSection({
  screenName,
  toSeat,
  canCollect,
  needsSeat,
  seat,
  when,
  film,
  choices,
  onDelivery,
  onPlace,
}: {
  screenName: string;
  /** The ways that need a seat: now, or at the interval. */
  toSeat: Delivery[];
  canCollect: boolean;
  needsSeat: boolean;
  seat: string;
  when: string | null;
  film: string | null;
  /** There is something to pick in the seat sheet. */
  choices: boolean;
  onDelivery: (delivery: Delivery) => void;
  /** Opens the sheet to pick the seat (or the show, or to collect instead). */
  onPlace: () => void;
}) {
  return (
    <section className="overflow-hidden rounded-2xl bg-card">
      {toSeat.length > 0 && canCollect && (
        <div role="radiogroup" aria-label="How you get it" className="m-2 grid grid-cols-2 gap-1 rounded-xl bg-white/5 p-1">
          {(
            [
              ["seat", "To my seat", Armchair],
              ["collect", "I'll collect", Store],
            ] as const
          ).map(([key, label, Icon]) => {
            const on = key === "seat" ? needsSeat : !needsSeat;
            return (
              <button
                key={key}
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => {
                  if (key === "collect") return onDelivery("collect");
                  if (!needsSeat) onDelivery(toSeat[0]!);
                  if (!seat) onPlace();
                }}
                className={cn(
                  "font-display flex h-10 items-center justify-center gap-2 rounded-lg text-[15px] font-bold transition-colors duration-300",
                  on ? "raised text-(--highlight)" : "text-muted-foreground",
                )}
                data-testid={`guest-way-${key}`}
              >
                <Icon className="size-4" aria-hidden /> {label}
              </button>
            );
          })}
        </div>
      )}
      <PlaceRow
        icon={needsSeat ? Armchair : Store}
        title={needsSeat ? (seat ? `Seat ${seat}` : "Pick your seat") : "Collect at the counter"}
        lines={[[screenName, when].filter(Boolean).join(" · "), film, !needsSeat ? "We'll call your order number when it's ready." : null]}
        onChange={choices ? onPlace : null}
        missing={needsSeat && !seat}
      />
    </section>
  );
}

/** Where the order goes, and the way to change it (null: there is nothing to choose). `missing`: no seat yet. */
function PlaceRow({
  icon: Icon,
  title,
  lines,
  onChange,
  missing,
}: {
  icon: LucideIcon;
  title: string;
  lines: (string | null)[];
  onChange: (() => void) | null;
  missing?: boolean;
}) {
  const row = (
    <>
      <span className={cn("flex size-10 shrink-0 items-center justify-center rounded-xl", missing ? "gold" : "bg-white/6 text-(--highlight)")}>
        <Icon className="size-5" aria-hidden />
      </span>
      <span className="min-w-0 flex-1">
        <span className="font-display block text-[17px] leading-6 font-extrabold">{title}</span>
        {lines.map(
          (line) =>
            line && (
              <span key={line} className="block text-[13px] leading-5 text-muted-foreground">
                {line}
              </span>
            ),
        )}
      </span>
    </>
  );
  const className = "flex min-h-18 w-full items-center gap-3.5 px-4 py-3 text-left";
  if (!onChange) return <div className={className}>{row}</div>;
  return (
    <button type="button" className={className} onClick={onChange} data-part="seat" data-testid="guest-change-place">
      {row}
      <span className="flex items-center gap-0.5 text-[15px] font-bold text-(--highlight)">
        {missing ? "Pick" : "Change"} <ChevronRight className="size-4" aria-hidden />
      </span>
    </button>
  );
}
