import type { CSSProperties, ReactNode } from "react";
import { ChevronRight, ShoppingBag } from "lucide-react";
import { cn } from "cn";
import { formatRupeesShort } from "@kg/core/cash";
import { Roll } from "@/components/roll";
import { photoUrl } from "@/lib/menu-items";

/** How far each photo sticks out from behind the one before it. */
const STEP = 16;

/**
 * The cart bar along the bottom, as the delivery apps have it: how many items are added and their total on the
 * left, "View cart" on the right. An item's photo lands here when it is added (motion.ts finds the place by the
 * `data-order-*` names); `landMs` is how long that takes, so the numbers change when it arrives.
 */
export function OrderBar({
  photos,
  count,
  totalPaise,
  landMs,
  onOpen,
  above,
}: {
  photos: { itemId: string; photoId: string }[];
  count: number;
  totalPaise: number;
  landMs: number;
  onOpen: () => void;
  /** A line over the bar (the spend target). */
  above?: ReactNode;
}) {
  const some = photos.length > 0;
  return (
    <div
      className="pointer-events-none fixed inset-x-0 bottom-0 z-40 bg-linear-to-t from-background via-background/80 to-transparent px-3 pt-8 pb-[max(0.75rem,env(safe-area-inset-bottom))]"
      style={{ "--land": `${landMs}ms` } as CSSProperties}
      data-order-bar
    >
      {above}
      <button
        type="button"
        className="bar-in gold press font-display pointer-events-auto relative mx-auto flex h-15 w-full max-w-xl items-center gap-3 overflow-hidden rounded-2xl px-3 text-left shadow-[0_0.75rem_2.5rem_-1rem_var(--primary)]"
        onClick={onOpen}
        data-testid="guest-checkout"
      >
        <span className="order-light" data-order-light aria-hidden />
        <span
          // One photo on the narrowest phones: the words need the room.
          className={cn("relative flex h-10 shrink-0 items-center transition-[width] duration-300", some ? "max-[359px]:w-10!" : "")}
          style={{ width: some ? 40 + (photos.length - 1) * STEP : 40 }}
          data-order-slot
          aria-hidden
        >
          {some ? (
            photos.map((p, n) => (
              // Already on the page in the menu, so nothing is loaded for this.
              // eslint-disable-next-line @next/next/no-img-element
              <img
                key={p.itemId}
                src={photoUrl(p.photoId)}
                alt=""
                className="order-photo absolute top-0 left-0 size-10 rounded-full object-cover max-[359px]:not-first:hidden"
                style={{ translate: `${n * STEP}px`, zIndex: photos.length - n }}
              />
            ))
          ) : (
            <span className="flex size-10 items-center justify-center rounded-full bg-black/10">
              <ShoppingBag className="size-5" />
            </span>
          )}
        </span>
        <span className="min-w-0 flex-1 leading-tight">
          <Roll value={count} text={(n) => `${n} ${n === 1 ? "item" : "items"} added`} className="text-[15px] font-extrabold" />
          <Roll value={totalPaise} text={formatRupeesShort} className="text-[13px] font-semibold opacity-75" />
        </span>
        <span className="flex shrink-0 items-center gap-1 text-base font-extrabold">
          View cart
          <ChevronRight className="size-5" strokeWidth={2.75} />
        </span>
      </button>
    </div>
  );
}
