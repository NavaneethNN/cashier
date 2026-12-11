import {
  CircleAlert,
  CircleCheck,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import { cn } from "@/lib/utils";
import type { StockRow } from "@/lib/vista-sheet";

/**
 * Charts for a Stock Closing Sheet, drawn with plain HTML (no chart library):
 *  - summary tiles: shortages, excesses, OK, not counted;
 *  - Variance (Physical − Vista Closing) per product as diverging bars around zero,
 *    shortages (red, left) first, excess (blue, right);
 *  - Stock movement per product: of the stock available (Opening + Received), the part
 *    sold, wasted and left (Vista Closing), with the physical count marked. Each row is
 *    scaled to its own stock, since products are counted in different units.
 * Every figure is also written as text, and each bar has a tooltip.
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

function Tile({
  label,
  value,
  icon: Icon,
  tone,
}: {
  label: string;
  value: number;
  icon: typeof CircleCheck;
  tone: "destructive" | "success" | "muted" | "primary";
}) {
  return (
    <div className="rounded-lg border bg-card px-3 py-2">
      <p className="flex items-center gap-1 text-[11px] text-muted-foreground">
        <Icon
          className={cn(
            "size-3",
            tone === "destructive" && "text-destructive",
            tone === "success" && "text-success",
            tone === "primary" && "text-primary",
          )}
        />
        {label}
      </p>
      <p className="text-lg font-semibold tabular-nums">{value}</p>
    </div>
  );
}

export function StockSummaryTiles({ rows }: { rows: StockRow[] }) {
  const counted = rows.filter((r) => r.variance !== null);
  return (
    <div className="@container">
      <div className="grid grid-cols-2 gap-2 @lg:grid-cols-4">
        <Tile
          label="Shortage"
          value={counted.filter((r) => r.variance! < 0).length}
          icon={TrendingDown}
          tone="destructive"
        />
        <Tile
          label="Excess"
          value={counted.filter((r) => r.variance! > 0).length}
          icon={TrendingUp}
          tone="primary"
        />
        <Tile
          label="OK"
          value={counted.filter((r) => r.variance === 0).length}
          icon={CircleCheck}
          tone="success"
        />
        <Tile
          label="Not counted"
          value={rows.filter((r) => r.remark?.includes("Not counted")).length}
          icon={CircleAlert}
          tone="muted"
        />
      </div>
    </div>
  );
}

const LEGEND = [
  { label: "Sold", className: "bg-chart-5" },
  { label: "Wastage", className: "bg-warning" },
  { label: "Vista closing", className: "bg-primary" },
];

/** Of each product's available stock: sold, wasted, left; the physical count marked. */
export function MovementChart({ rows }: { rows: StockRow[] }) {
  const shown = rows.filter(
    (r) =>
      r.inReport &&
      [
        r.opening,
        r.received,
        r.sales,
        r.wastage,
        r.vistaClosing,
        r.physical,
      ].some((v) => v !== null && v !== 0),
  );
  if (shown.length === 0) return null;
  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
        {LEGEND.map((l) => (
          <span key={l.label} className="flex items-center gap-1">
            <span
              className={cn("inline-block size-2.5 rounded-sm", l.className)}
            />
            {l.label}
          </span>
        ))}
        <span className="flex items-center gap-1">
          <span className="inline-block h-3 w-0.5 bg-foreground" /> Physical
          count
        </span>
      </div>
      <ul className="space-y-1.5">
        {shown.map((r) => {
          const available = (r.opening ?? 0) + (r.received ?? 0);
          const sold = r.sales ?? 0;
          const waste = r.wastage ?? 0;
          const left = r.vistaClosing ?? 0;
          // The physical count is drawn where the Vista closing ends when they agree.
          const used = Math.max(sold, 0) + Math.max(waste, 0);
          const scale = Math.max(
            available,
            used + left,
            used + (r.physical ?? 0),
          );
          const pct = (n: number) =>
            scale > 0 ? `${(Math.max(n, 0) / scale) * 100}%` : "0%";
          const parts = [
            `Opening ${fmt(r.opening ?? 0)}`,
            r.received ? `Received ${signed(r.received)}` : null,
            `Sold ${fmt(sold)}`,
            waste ? `Wastage ${fmt(waste)}` : null,
            `Vista ${fmt(left)}`,
            r.physical !== null ? `Physical ${fmt(r.physical)}` : null,
          ].filter(Boolean);
          return (
            <li
              key={r.name}
              className="text-xs"
              title={`${r.name}: ${parts.join(" · ")}`}
            >
              <div className="flex flex-wrap items-baseline justify-between gap-x-2">
                <span className="font-medium">{r.name}</span>
                <span className="tabular-nums text-muted-foreground">
                  {parts.join(" · ")}
                </span>
              </div>
              <div className="relative mt-0.5 flex h-2.5 gap-px overflow-hidden rounded-sm bg-muted">
                {scale > 0 && (
                  <>
                    <span
                      className="h-full rounded-l-sm bg-chart-5"
                      style={{ width: pct(sold) }}
                    />
                    {waste > 0 && (
                      <span
                        className="h-full bg-warning"
                        style={{ width: pct(waste) }}
                      />
                    )}
                    <span
                      className="h-full rounded-r-sm bg-primary"
                      style={{ width: pct(left) }}
                    />
                    {r.physical !== null && (
                      <span
                        className="absolute inset-y-0 w-0.5 bg-foreground"
                        style={{
                          left: `min(${pct(used + r.physical)}, calc(100% - 2px))`,
                        }}
                      />
                    )}
                  </>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
