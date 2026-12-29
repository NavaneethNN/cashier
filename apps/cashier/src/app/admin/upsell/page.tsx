import type { Metadata } from "next";
import { Suspense } from "react";
import { PageHeader } from "@/components/page-header";
import { PermitProvider } from "@/components/permit";
import { QrOffNote } from "@/components/qr/qr-off-note";
import { TableSkeleton } from "@/components/skeletons";
import { requirePermission } from "@/lib/auth/dal";
import { getQrCategories, getQrMenuItems } from "@/lib/data/qr";
import { getUpsellRules } from "@/lib/data/upsell";
import { can } from "@/lib/permissions";
import { getQrSetting } from "@kg/qr/qr-setting";
import { menuPrices, planTarget } from "@kg/qr/spend-target";
import { UpsellManager } from "./upsell-manager";

export const metadata: Metadata = { title: "Upsell" };

export default function UpsellPage() {
  return (
    <>
      <PageHeader title="Upsell" description="What guests are offered when they add an item to their QR order." />
      <Suspense fallback={<TableSkeleton rows={4} columns={3} />}>
        <Upsell />
      </Suspense>
    </>
  );
}

async function Upsell() {
  const session = await requirePermission("qr_upsell");
  const setting = await getQrSetting();
  if (!setting.enabled) return <QrOffNote canOpenSettings={can(session.access, "settings", "EDIT")} />;
  const [categories, items, rules] = await Promise.all([getQrCategories(), getQrMenuItems(), getUpsellRules()]);
  // What guests would see now, from today's prices.
  const prices = menuPrices(items.filter((i) => i.isActive));
  const examples = [22000, 43000, 80000, 112000].flatMap((cartPaise) => {
    const plan = planTarget(cartPaise, prices);
    return plan ? [{ cartPaise, ...plan }] : [];
  });
  return (
    <PermitProvider access={session.access} area="qr_upsell">
      <UpsellManager categories={categories} items={items} rules={rules} spendTarget={{ on: setting.spendTarget, examples }} />
    </PermitProvider>
  );
}
