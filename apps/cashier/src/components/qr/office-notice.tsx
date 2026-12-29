import Link from "next/link";
import { ArrowRight, TriangleAlert } from "lucide-react";
import type { Session } from "@/lib/auth/dal";
import { seesAllOrders } from "@/lib/permissions";
import { countLeftOpen } from "@kg/qr/orders";
import { getQrSetting } from "@kg/qr/qr-setting";
import { countRefundsDue } from "@kg/qr/refunds";

/** On the dashboard: QR orders that need the office. Cash to give back, and orders of earlier days nobody finished. */
export async function QrOfficeNotice({ session }: { session: Session }) {
  if (!seesAllOrders(session.access) || !(await getQrSetting()).enabled) return null;
  const [refunds, left] = await Promise.all([countRefundsDue(), countLeftOpen()]);
  const parts = [
    refunds > 0 && `cash to give back for ${refunds} ${refunds === 1 ? "payment" : "payments"}`,
    left > 0 && `${left} ${left === 1 ? "order" : "orders"} of earlier days not finished`,
  ].filter(Boolean);
  if (parts.length === 0) return null;
  return (
    <Link
      href="/admin/orders"
      className="flex items-center gap-3 rounded-2xl border border-amber-400 bg-amber-50 p-4 text-amber-900 hover:bg-amber-100"
      data-testid="qr-office-notice"
    >
      <TriangleAlert className="size-5 shrink-0" aria-hidden />
      <span className="min-w-0 flex-1 font-medium">QR orders: {parts.join(", ")}</span>
      <ArrowRight className="size-4 shrink-0" aria-hidden />
    </Link>
  );
}
