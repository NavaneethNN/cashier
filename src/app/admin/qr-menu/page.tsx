import type { Metadata } from "next";
import { Suspense } from "react";
import { PageHeader } from "@/components/page-header";
import { PermitProvider } from "@/components/permit";
import { QrOffNote } from "@/components/qr/qr-off-note";
import { TableSkeleton } from "@/components/skeletons";
import { requirePermission } from "@/lib/auth/dal";
import { getLinkableProducts, getQrCategories, getQrMenuItems } from "@/lib/data/qr";
import { getQrSetting } from "@/lib/data/qr-setting";
import { getSections } from "@/lib/data/sections";
import { can } from "@/lib/permissions";
import { QrMenuManager } from "./qr-menu-manager";

export const metadata: Metadata = { title: "QR menu" };

export default function QrMenuPage() {
  return (
    <>
      <PageHeader title="QR menu" description="What guests can order by scanning their screen's QR code." />
      <Suspense fallback={<TableSkeleton rows={6} columns={4} />}>
        <QrMenu />
      </Suspense>
    </>
  );
}

async function QrMenu() {
  const session = await requirePermission("qr_menu");
  const setting = await getQrSetting();
  if (!setting.enabled) return <QrOffNote canOpenSettings={can(session.access, "settings", "EDIT")} />;
  const [categories, items, products, sections] = await Promise.all([getQrCategories(), getQrMenuItems(), getLinkableProducts(), getSections()]);
  return (
    <PermitProvider access={session.access} area="qr_menu">
      <QrMenuManager
        categories={categories}
        items={items}
        products={products}
        sections={sections.filter((s) => s.isActive).map((s) => ({ id: s.id, name: s.name }))}
      />
    </PermitProvider>
  );
}
