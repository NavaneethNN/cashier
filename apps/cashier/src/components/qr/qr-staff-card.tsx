import Link from "next/link";
import { ChevronRight, ReceiptText } from "lucide-react";
import { getQrSetting } from "@kg/qr/qr-setting";
import { getOpenOrders } from "@kg/qr/orders";
import { orderCards } from "@kg/qr/routing";
import type { Session } from "@/lib/auth/dal";
import { NO_SECTION_TODAY, sectionChoice } from "@/lib/qr/section-choice";

/** On the staff home: the link to the QR orders, with what is waiting in the person's section. For roles that may view orders. */
export async function QrStaffCard({ session }: { session: Session }) {
  const setting = await getQrSetting();
  if (!setting.enabled) return null;
  const [open, { sections, section, all }] = await Promise.all([getOpenOrders(), sectionChoice(session)]);
  const none = !all && section === null;
  const cards = none ? [] : orderCards(open, section, setting.pickupStep);
  const fresh = cards.filter((c) => c.stage === "new").length;
  const making = cards.filter((c) => c.stage === "making").length;
  const name = sections.find((s) => s.id === section)?.name;
  const text = none ? NO_SECTION_TODAY : `${name ? `${name}: ` : ""}${fresh + making === 0 ? "no open QR orders" : `${fresh} new, ${making} preparing`}`;
  return (
    <Link
      href="/staff/orders"
      className="flex items-center gap-3 rounded-2xl border bg-card p-4 transition-colors hover:bg-muted/50"
      data-testid="qr-orders-link"
    >
      <ReceiptText className="size-5 text-primary" aria-hidden />
      <span className="min-w-0 flex-1">
        <span className="block font-medium">Orders</span>
        <span className="block text-sm text-muted-foreground">{text.charAt(0).toUpperCase() + text.slice(1)}</span>
      </span>
      <ChevronRight className="size-4 text-muted-foreground" aria-hidden />
    </Link>
  );
}
