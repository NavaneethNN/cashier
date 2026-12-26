import Link from "next/link";
import { ChefHat, ChevronRight, HandPlatter } from "lucide-react";
import { getQrSetting } from "@/lib/data/qr-setting";
import type { Access } from "@/lib/permissions";
import { getOpenOrders } from "@/lib/qr/orders";

/** On the staff home: links to the Kitchen display and the counter's order list, with what is waiting. */
export async function QrStaffCard({ access }: { access: Access }) {
  const setting = await getQrSetting();
  if (!setting.enabled) return null;
  const open = await getOpenOrders();
  const toPrepare = open.filter((o) => o.status !== "ready").length;
  const ready = open.filter((o) => o.status === "ready").length;
  const kitchen = access.isSuper || access.preparesOrders;
  const counter = access.isSuper || access.handsOverOrders || access.takesQrPayments;
  return (
    <div className="grid gap-2 sm:grid-cols-2" data-testid="qr-staff-links">
      {kitchen && (
        <Link href="/staff/kitchen" className="flex items-center gap-3 rounded-2xl border bg-card p-4 transition-colors hover:bg-muted/50" data-testid="qr-kitchen-link">
          <ChefHat className="size-5 text-primary" aria-hidden />
          <span className="min-w-0 flex-1">
            <span className="block font-medium">Kitchen display</span>
            <span className="block text-sm text-muted-foreground">{toPrepare ? `${toPrepare} QR ${toPrepare === 1 ? "order" : "orders"} to prepare` : "No QR orders to prepare"}</span>
          </span>
          <ChevronRight className="size-4 text-muted-foreground" aria-hidden />
        </Link>
      )}
      {counter && (
        <Link href="/staff/orders" className="flex items-center gap-3 rounded-2xl border bg-card p-4 transition-colors hover:bg-muted/50" data-testid="qr-orders-link">
          <HandPlatter className="size-5 text-primary" aria-hidden />
          <span className="min-w-0 flex-1">
            <span className="block font-medium">QR orders</span>
            <span className="block text-sm text-muted-foreground">{ready ? `${ready} ready to hand over` : `${open.length} open`}</span>
          </span>
          <ChevronRight className="size-4 text-muted-foreground" aria-hidden />
        </Link>
      )}
    </div>
  );
}
