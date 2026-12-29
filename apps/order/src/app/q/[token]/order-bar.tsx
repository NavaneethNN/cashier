import type { CSSProperties } from "react";
import { ArrowRight } from "lucide-react";
import { cn } from "cn";
import { formatRupeesShort } from "@kg/core/cash";
import { Button } from "@kg/ui/button";
import { Roll } from "@/components/roll";

/** How far each photo sticks out from behind the one before it. */
const STEP = 18;

/**
 * The order so far, always in reach: the photos added last, how much, and the way on. An item's photo lands
 * here when it is added (motion.ts finds the place by the `data-order-*` names); `landMs` is how long that takes,
 * so the numbers change when it arrives.
 */
export function OrderBar({
  photos,
  count,
  totalPaise,
  landMs,
  onOpen,
}: {
  photos: { itemId: string; photoId: string }[];
  count: number;
  totalPaise: number;
  landMs: number;
  onOpen: () => void;
}) {
  const some = photos.length > 0;
  return (
    <div
      className="pointer-events-none fixed inset-x-0 bottom-0 z-40 bg-linear-to-t from-background via-background/85 to-transparent px-5 pt-10 pb-[max(1rem,env(safe-area-inset-bottom))]"
      style={{ "--land": `${landMs}ms` } as CSSProperties}
      data-order-bar
    >
      <Button
        className="bar-in gold press font-display pointer-events-auto relative mx-auto flex h-16 w-full max-w-lg justify-start gap-3 overflow-hidden rounded-full border-0 px-2.5 text-[17px] font-semibold shadow-[0_0.75rem_2.5rem_-1rem_var(--primary)] hover:bg-primary"
        onClick={onOpen}
        data-testid="guest-checkout"
      >
        <span className="order-light" data-order-light aria-hidden />
        <span
          // One photo on the narrowest phones: the amount needs the room.
          className={cn("relative h-11 shrink-0 transition-[width] duration-300", some ? "max-[359px]:w-11!" : "ml-1")}
          style={{ width: some ? 44 + (photos.length - 1) * STEP : 0 }}
          data-order-slot
          aria-hidden
        >
          {photos.map((p, n) => (
            // Already on the page in the menu, so nothing is loaded for this.
            // eslint-disable-next-line @next/next/no-img-element
            <img
              key={p.itemId}
              src={`/api/photo/${p.photoId}`}
              alt=""
              className="order-photo absolute top-0 left-0 size-11 rounded-full object-cover max-[359px]:not-first:hidden"
              style={{ translate: `${n * STEP}px`, zIndex: photos.length - n }}
            />
          ))}
        </span>
        <span className="min-w-0 flex-1 text-left leading-tight">
          <Roll value={totalPaise} text={formatRupeesShort} className="text-lg" />
          <Roll value={count} text={(n) => `${n} ${n === 1 ? "item" : "items"}`} className="text-[13px] font-medium opacity-75" />
        </span>
        <span className="flex items-center gap-2.5">
          Continue
          <span className="flex size-11 items-center justify-center rounded-full bg-black/12">
            <ArrowRight className="size-5" />
          </span>
        </span>
      </Button>
    </div>
  );
}
