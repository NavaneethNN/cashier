import { Gift, PartyPopper, Plus } from "lucide-react";
import { cn } from "cn";
import { formatRupeesShort } from "@kg/core/cash";
import type { SpendTarget } from "@kg/qr/spend-target";

/**
 * The spend target on the bill (Admin → Upsell): how much more to add for the money off, with a bar
 * that fills as items go in, the way the quick-commerce apps show it. Reached, it says the money is off.
 */
export function SpendGoal({ target, totalPaise, onMore }: { target: SpendTarget; totalPaise: number; onMore: () => void }) {
  const left = target.targetPaise - totalPaise;
  const done = left <= 0;
  const filled = Math.min(100, Math.max(4, (totalPaise / target.targetPaise) * 100));
  const reward = formatRupeesShort(target.rewardPaise);
  return (
    <section
      className={cn("goal relative overflow-hidden rounded-2xl bg-card px-4 pt-3.5 pb-4", done && "goal-done")}
      aria-live="polite"
      data-testid="guest-spend-target"
      data-done={done}
    >
      <div className="flex items-center gap-3">
        <span className={cn("flex size-10 shrink-0 items-center justify-center rounded-full", done ? "gold" : "raised text-(--highlight)")} aria-hidden>
          {done ? <PartyPopper className="size-5" /> : <Gift className="size-5" />}
        </span>
        <div className="min-w-0 flex-1 leading-snug">
          <p className="font-display text-[15px] font-extrabold">
            {done ? (
              <>{reward} off unlocked</>
            ) : (
              <>
                Add <span className="text-(--highlight) tabular-nums">{formatRupeesShort(left)}</span> more to get {reward} off
              </>
            )}
          </p>
          <p className="text-[13px] text-muted-foreground tabular-nums">
            {done ? "Taken off your bill below." : `On this order, at ${formatRupeesShort(target.targetPaise)} or more`}
          </p>
        </div>
        {!done && (
          <button
            type="button"
            className="raised press font-display flex h-9 shrink-0 items-center gap-1 rounded-lg px-3 text-sm font-extrabold text-(--highlight)"
            onClick={onMore}
            data-testid="guest-spend-target-more"
          >
            <Plus className="size-4" strokeWidth={3} /> Add
          </button>
        )}
      </div>
      <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-white/8" role="presentation">
        <div className="gold h-full rounded-full transition-[width] duration-700 ease-out" style={{ width: `${filled}%` }} />
      </div>
    </section>
  );
}

/** The same, in a line over the cart bar while the guest is back on the menu. */
export function GoalLine({ target, totalPaise }: { target: SpendTarget; totalPaise: number }) {
  const left = target.targetPaise - totalPaise;
  const done = left <= 0;
  return (
    <p
      className="bar-in font-display pointer-events-none mx-auto mb-2 flex w-fit max-w-xl items-center gap-1.5 rounded-full bg-card/95 px-3.5 py-1.5 text-[13px] font-bold shadow-lg ring-1 ring-white/8 tabular-nums"
      data-testid="guest-goal-line"
    >
      {done ? <PartyPopper className="size-3.5 text-(--highlight)" aria-hidden /> : <Gift className="size-3.5 text-(--highlight)" aria-hidden />}
      {done ? (
        `${formatRupeesShort(target.rewardPaise)} off unlocked`
      ) : (
        <>
          <span className="text-(--highlight)">{formatRupeesShort(left)}</span> more for {formatRupeesShort(target.rewardPaise)} off
        </>
      )}
    </p>
  );
}
