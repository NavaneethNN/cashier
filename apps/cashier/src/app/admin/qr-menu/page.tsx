import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { cn } from "cn";
import { PageHeader } from "@/components/page-header";
import { PermitProvider } from "@/components/permit";
import { QrOffNote } from "@/components/qr/qr-off-note";
import { TableSkeleton } from "@/components/skeletons";
import { requirePermission } from "@/lib/auth/dal";
import { getLinkableProducts, getQrCategories, getQrMenuItems } from "@/lib/data/qr";
import { getQrSetting } from "@kg/qr/qr-setting";
import { getSections } from "@/lib/data/sections";
import { can } from "@/lib/permissions";
import { MadeInTable } from "./made-in-table";
import { QrMenuManager } from "./qr-menu-manager";

export const metadata: Metadata = { title: "QR menu" };

const TABS = [
  { tab: null, label: "Items", href: "/admin/qr-menu" },
  { tab: "made-in", label: "Made in", href: "/admin/qr-menu?tab=made-in" },
];

export default function QrMenuPage({ searchParams }: PageProps<"/admin/qr-menu">) {
  return (
    <>
      <PageHeader title="QR menu" description="What guests can order by scanning their screen's QR code." />
      <Suspense fallback={<TableSkeleton rows={6} columns={4} />}>
        <QrMenu searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function QrMenu({ searchParams }: Pick<PageProps<"/admin/qr-menu">, "searchParams">) {
  const session = await requirePermission("qr_menu");
  const setting = await getQrSetting();
  if (!setting.enabled) return <QrOffNote canOpenSettings={can(session.access, "settings", "EDIT")} />;
  const [categories, items, products, sections] = await Promise.all([getQrCategories(), getQrMenuItems(), getLinkableProducts(), getSections()]);
  const madeIn = (await searchParams).tab === "made-in";
  // One without deliveries stays only while an item is still ticked for it, so it can be unticked.
  const makers = sections
    .filter((s) => s.isActive && (!setting.noDeliveries.includes(s.id) || items.some((i) => i.sectionIds.includes(s.id))))
    .map((s) => ({ id: s.id, name: s.name }));
  return (
    <PermitProvider access={session.access} area="qr_menu">
      <nav className="flex gap-1" aria-label="QR menu views">
        {TABS.map((t) => {
          const on = (t.tab === "made-in") === madeIn;
          return (
            <Link
              key={t.label}
              href={t.href}
              aria-current={on ? "page" : undefined}
              className={cn("rounded-lg px-4 py-2 text-sm font-medium", on ? "bg-primary text-primary-foreground" : "text-foreground hover:bg-muted")}
              data-testid={`qr-menu-tab-${t.tab ?? "items"}`}
            >
              {t.label}
            </Link>
          );
        })}
      </nav>
      {madeIn ? (
        <MadeInTable categories={categories} items={items} sections={makers} />
      ) : (
        <QrMenuManager categories={categories} items={items} products={products} sections={makers} />
      )}
    </PermitProvider>
  );
}
