import type { ReactNode } from "react";
import { StepPill } from "@/components/status-badge";
import { formatQuantity, reductionOf } from "@kg/core/quantity";

/* Presentational parts shared by the real count page and practice mode. */

export type SummaryItem = {
  productId: string;
  productName: string;
  unit: string;
  opening: number | null;
  adjustment: number;
  closing: number | null;
};

export function StepInfo({
  label,
  done,
  pill,
  detail,
}: {
  label: string;
  done: boolean;
  pill: string;
  detail: ReactNode;
}) {
  return (
    <div className="flex min-w-0 items-center justify-between gap-2 rounded-xl border bg-background/40 px-3 py-2.5">
      <div className="min-w-0">
        <p className="text-sm font-medium">{label}</p>
        <p className="truncate text-xs text-muted-foreground">{detail}</p>
      </div>
      <StepPill done={done} label={pill} />
    </div>
  );
}

export function CompletedSummary({ items }: { items: SummaryItem[] }) {
  return (
    <div className="overflow-hidden rounded-2xl border bg-card">
      <table className="w-full text-sm">
        <thead className="bg-muted/50 text-xs text-muted-foreground">
          <tr>
            <th className="px-3 py-2.5 text-left font-medium">Product</th>
            <th className="px-3 py-2.5 text-right font-medium">Opening</th>
            <th className="px-3 py-2.5 text-right font-medium">Closing</th>
            <th className="px-3 py-2.5 text-right font-medium">
              Sale / Reduction
            </th>
          </tr>
        </thead>
        <tbody className="divide-y">
          {items.map((item) => (
            <tr key={item.productId}>
              <td className="px-3 py-2.5">
                <p className="font-medium">{item.productName}</p>
                <p className="text-xs text-muted-foreground">{item.unit}</p>
              </td>
              <td className="px-3 py-2.5 text-right tabular-nums">
                {item.opening === null ? "—" : formatQuantity(item.opening)}
                {item.adjustment !== 0 && (
                  <span className="block text-xs text-muted-foreground">
                    {item.adjustment > 0 ? "+" : ""}
                    {formatQuantity(item.adjustment)} adj.
                  </span>
                )}
              </td>
              <td className="px-3 py-2.5 text-right tabular-nums">
                {formatQuantity(item.closing)}
              </td>
              <td className="px-3 py-2.5 text-right font-semibold tabular-nums text-primary">
                {formatQuantity(
                  reductionOf(item.opening, item.closing, item.adjustment),
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
