"use client";

import { Store, X } from "lucide-react";
import { cn } from "cn";
import { SHEET, SheetFooter } from "@/components/sheet";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@kg/ui/dialog";
import { NativeSelect } from "@kg/ui/native-select";
import type { Delivery } from "@kg/qr/seats";
import { zonedClock } from "@kg/qr/show-times";
import { SeatPicker } from "../seat-picker";
import type { ScreenView, Show } from "../types";

/** The sheet over the cart to pick the show, when the order comes (now or at the interval) and the seat, or to collect instead. */
export function PlaceSheet({
  open,
  onClose,
  screen,
  shows,
  show,
  onShow,
  toSeat,
  needsSeat,
  chosen,
  interval,
  seat,
  onSeat,
  onDelivery,
  canCollect,
}: {
  open: boolean;
  onClose: () => void;
  screen: ScreenView;
  shows: Show[] | null;
  show: Show | null;
  onShow: (showId: string) => void;
  /** The ways that need a seat: now, or at the interval. */
  toSeat: Delivery[];
  needsSeat: boolean;
  chosen: Delivery;
  /** The interval's time, when the show has one. */
  interval: string | null;
  seat: string;
  onSeat: (seat: string) => void;
  onDelivery: (delivery: Delivery) => void;
  canCollect: boolean;
}) {
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className={cn(SHEET, "min-h-[min(30rem,88dvh)]")} showCloseButton={false}>
        <div className="flex shrink-0 items-start gap-3 px-5 pt-5 pb-4">
          <div className="min-w-0 flex-1">
            <DialogTitle className="font-headline text-[1.375rem]">{toSeat.length === 0 ? "Your show" : "Where are you sitting?"}</DialogTitle>
            <DialogDescription className="mt-1 text-[15px]">{toSeat.length > 0 ? "It's on your ticket." : "Pick the show you are at."}</DialogDescription>
          </div>
          <button type="button" className="-mr-2 flex size-10 items-center justify-center rounded-full bg-white/7" aria-label="Close" onClick={onClose}>
            <X className="size-5" />
          </button>
        </div>
        <div className="step grid min-h-0 flex-1 content-start gap-4 overflow-y-auto overscroll-contain px-5 pb-5">
          {show && shows && shows.length > 1 && (
            <NativeSelect
              aria-label="Your show"
              className="[&>select]:h-13 [&>select]:rounded-xl [&>select]:border-white/10 [&>select]:bg-white/6 [&>select]:px-4 [&>select]:text-base"
              value={show.id}
              onChange={(e) => onShow(e.target.value)}
            >
              {shows.map((s) => (
                <option key={s.id} value={s.id}>
                  {zonedClock(new Date(s.startsAt))} · {s.title}
                </option>
              ))}
            </NativeSelect>
          )}
          {toSeat.length > 1 && (
            <div role="radiogroup" aria-label="When" className="grid grid-cols-2 gap-1 rounded-xl bg-white/6 p-1">
              {toSeat.map((d) => {
                const on = d === (needsSeat ? chosen : toSeat[0]);
                return (
                  <button
                    key={d}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    onClick={() => onDelivery(d)}
                    className={cn(
                      "font-display h-11 rounded-lg px-2 text-[15px] font-bold transition-colors duration-300",
                      on ? "raised text-(--highlight)" : "text-muted-foreground",
                    )}
                    data-testid={`guest-delivery-${d}`}
                  >
                    {d === "seat" ? "Bring it now" : interval ? `Interval, ${interval}` : "At the interval"}
                  </button>
                );
              })}
            </div>
          )}
          {toSeat.length > 0 && (
            <SeatPicker
              rows={screen.rows}
              blocked={screen.blocked}
              value={seat}
              onPick={(picked) => {
                if (!needsSeat) onDelivery(toSeat[0]!);
                onSeat(picked);
                // A moment to see it marked.
                setTimeout(onClose, 260);
              }}
            />
          )}
        </div>
        {canCollect && (
          <SheetFooter>
            <button
              type="button"
              className="raised press font-display flex h-13 w-full items-center justify-center gap-2 rounded-xl text-base font-bold"
              onClick={() => {
                onDelivery("collect");
                onClose();
              }}
              data-testid="guest-delivery-collect"
            >
              {toSeat.length > 0 ? (
                <>
                  <Store className="size-5 text-(--highlight)" /> I&apos;ll collect at the counter
                </>
              ) : (
                "Continue"
              )}
            </button>
          </SheetFooter>
        )}
      </DialogContent>
    </Dialog>
  );
}
