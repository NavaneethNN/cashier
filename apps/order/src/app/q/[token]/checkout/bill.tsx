import { LockKeyhole } from "lucide-react";
import { formatRupees } from "@kg/core/cash";

/** The bill, and how the guest pays. `discount`: the spend target's money off, once reached. */
export function Bill({ total, discount }: { total: number; discount: number }) {
  return (
    <>
      <section className="rounded-2xl bg-card px-4 py-4" aria-labelledby="guest-bill">
        <h3 id="guest-bill" className="font-display font-extrabold">
          Bill details
        </h3>
        <p className="mt-2.5 flex justify-between text-[15px] text-foreground/85 tabular-nums">
          <span>Item total</span>
          <span>{formatRupees(total)}</span>
        </p>
        {discount > 0 && (
          <p className="mt-2 flex justify-between text-[15px] text-(--highlight) tabular-nums" data-testid="guest-bill-discount">
            <span>Spend target reward</span>
            <span>−{formatRupees(discount)}</span>
          </p>
        )}
        <p className="dashed font-display mt-3 flex justify-between border-t pt-3 text-[17px] font-extrabold tabular-nums">
          <span>To pay</span>
          <span>{formatRupees(total - discount)}</span>
        </p>
      </section>

      <p className="flex items-center justify-center gap-1.5 px-4 pb-2 text-center text-xs text-muted-foreground">
        <LockKeyhole className="size-3.5 shrink-0" aria-hidden /> UPI or card. Your order is placed once it is paid.
      </p>
    </>
  );
}
