import { cn } from "@kg/ui/utils";

/**
 * The Variance chart of a Stock Closing Sheet, drawn with plain HTML (no chart library):
 * Variance (Physical − Vista Closing) per product as diverging bars around zero, shortages
 * (red, left) first, excess (blue, right). Every figure is also written as text, and each
 * bar has a tooltip.
 */

const fmt = (n: number) =>
  n.toLocaleString("en-IN", { maximumFractionDigits: 3 });
const signed = (n: number) => (n > 0 ? `+${fmt(n)}` : fmt(n));

export type VarianceItem = { name: string; variance: number; note?: string };

/** Diverging bars around zero: shortage left in red, excess right in blue. */
export function VarianceChart({
  items,
  testId,
}: {
  items: VarianceItem[];
  testId?: string;
}) {
  const max = Math.max(...items.map((i) => Math.abs(i.variance)), 0);
  if (items.length === 0) return null;
  const sorted = [...items].sort((a, b) => a.variance - b.variance);
  return (
    <div data-testid={testId}>
      <div className="mb-1 grid grid-cols-[minmax(0,8rem)_1fr_3.5rem] gap-2 text-[11px] text-muted-foreground sm:grid-cols-[minmax(0,13rem)_1fr_5rem]">
        <span />
        <span className="flex justify-between whitespace-nowrap">
          <span>
            ← Short<span className="hidden sm:inline">age</span>
          </span>
          <span>Excess →</span>
        </span>
        <span className="text-right whitespace-nowrap">
          <span className="sm:hidden">Diff</span>
          <span className="hidden sm:inline">Physical − Vista</span>
        </span>
      </div>
      <ul className="space-y-1">
        {sorted.map((item) => {
          const pct = max === 0 ? 0 : (Math.abs(item.variance) / max) * 50;
          const tip = `${item.name}: ${item.variance === 0 ? "OK" : item.variance < 0 ? `short ${fmt(-item.variance)}` : `excess ${fmt(item.variance)}`}${item.note ? ` (${item.note})` : ""}`;
          return (
            <li
              key={item.name}
              className="grid grid-cols-[minmax(0,8rem)_1fr_3.5rem] items-center gap-2 text-xs sm:grid-cols-[minmax(0,13rem)_1fr_5rem]"
              title={tip}
            >
              <span className="truncate" title={item.name}>
                {item.name}
              </span>
              <span className="relative h-4 rounded-sm bg-muted/50">
                <span className="absolute inset-y-0 left-1/2 w-px bg-muted-foreground/40" />
                {item.variance !== 0 && (
                  <span
                    className={cn(
                      "absolute inset-y-0.5",
                      item.variance < 0
                        ? "rounded-l bg-destructive"
                        : "rounded-r bg-primary",
                    )}
                    style={
                      item.variance < 0
                        ? { right: "50%", width: `max(${pct}%, 2px)` }
                        : { left: "50%", width: `max(${pct}%, 2px)` }
                    }
                  />
                )}
              </span>
              <span
                className={cn(
                  "text-right font-medium tabular-nums",
                  item.variance < 0 && "text-destructive",
                )}
              >
                {item.variance === 0 ? "OK" : signed(item.variance)}
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
