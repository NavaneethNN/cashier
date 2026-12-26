"use client";

import Link, { useLinkStatus } from "next/link";
import { useSelectedLayoutSegment } from "next/navigation";
import { Suspense } from "react";
import {
  Activity,
  Banknote,
  Boxes,
  ChartColumn,
  CreditCard,
  CalendarClock,
  ClipboardCheck,
  ClipboardList,
  Clapperboard,
  Clock,
  FileSpreadsheet,
  FlaskConical,
  LayoutDashboard,
  LayoutGrid,
  Loader2,
  QrCode,
  ReceiptText,
  type LucideIcon,
  ScrollText,
  Settings,
  ShieldCheck,
  Tags,
  Users,
  Wallet,
} from "lucide-react";
import { cn } from "cn";
import { type Access, type Area, can, hasOffice, menuAreas, MY_CASH_PATH } from "@/lib/permissions";

/** The link's icon, swapped for a spinner while the page it opens is loading. */
function NavIcon({ icon: Icon, className }: { icon: LucideIcon; className?: string }) {
  const { pending } = useLinkStatus();
  return pending ? <Loader2 className={cn(className, "animate-spin text-primary")} aria-hidden /> : <Icon className={className} aria-hidden />;
}

export const AREA_ICON: Record<Area, LucideIcon> = {
  roster: CalendarClock,
  shifts: Clock,
  staff: Users,
  products: Boxes,
  sections: LayoutGrid,
  closing: FileSpreadsheet,
  opening: ClipboardList,
  cash: Wallet,
  activity: Activity,
  audit: ScrollText,
  test_mode: FlaskConical,
  qr_orders: ReceiptText,
  qr_menu: QrCode,
  qr_screens: Clapperboard,
  settings: Settings,
};

type Item = { href: string; label: string; icon: LucideIcon };

/** The menu for a role: only what it opens (the QR pages only while QR ordering is on). */
function navItems(access: Access, qrOn: boolean): Item[] {
  const items: Item[] = [];
  if (access.onRoster) items.push({ href: "/staff", label: "My shift", icon: ClipboardCheck });
  if (hasOffice(access)) items.push({ href: "/admin", label: "Dashboard", icon: LayoutDashboard });
  // People on the roster declare on their staff pages.
  if (access.declaresCash && !access.onRoster) items.push({ href: MY_CASH_PATH, label: "My Cash", icon: Banknote });
  for (const a of menuAreas(access, qrOn)) {
    items.push({ href: a.href, label: a.label, icon: AREA_ICON[a.key] });
    // Categories are a tab under Products; without Products they get their own page.
    if (a.key === "closing" && !can(access, "products")) items.push({ href: "/admin/categories", label: "Categories", icon: Tags });
    if (a.key === "staff" && access.isSuper) items.push({ href: "/admin/roles", label: "Roles", icon: ShieldCheck });
    if (a.key === "qr_orders") items.push({ href: "/admin/qr-sales", label: "QR sales", icon: ChartColumn });
  }
  // The Razorpay account and QR billing are for super admins only.
  if (qrOn && access.isSuper) items.push({ href: "/admin/payments", label: "Payments", icon: CreditCard });
  return items;
}

/** The first path segment under /admin a link stands for (null for the dashboard, undefined for a link that leaves it). */
const segmentOf = (href: string) => (href === "/admin" ? null : href.startsWith("/admin/") ? href.split("/")[2] : undefined);

/**
 * The active highlight depends on the URL, which is runtime data on dynamic
 * routes, so the links render first and the highlight streams in.
 */
export function AdminNav({ access, kind, qrOn = false }: { access: Access; kind: "sidebar" | "mobile"; qrOn?: boolean }) {
  const Links = kind === "sidebar" ? SidebarLinks : MobileLinks;
  const items = navItems(access, qrOn);
  return (
    <Suspense fallback={<Links items={items} isActive={() => false} />}>
      <WithSegment render={(current) => <Links items={items} isActive={(href) => segmentOf(href) === current} />} />
    </Suspense>
  );
}

function WithSegment({ render }: { render: (current: string | null) => React.ReactNode }) {
  return render(useSelectedLayoutSegment());
}

type LinksProps = { items: Item[]; isActive: (href: string) => boolean };

function SidebarLinks({ items, isActive }: LinksProps) {
  return (
    <nav className="grid gap-1" aria-label="Admin">
      {items.map(({ href, label, icon }) => {
        const active = isActive(href);
        return (
          <Link
            key={href}
            href={href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "flex h-9 items-center gap-2.5 rounded-lg px-3 text-sm transition-colors",
              active ? "bg-sidebar-accent font-medium text-sidebar-accent-foreground" : "text-muted-foreground hover:bg-sidebar-accent/60 hover:text-foreground",
            )}
          >
            <NavIcon icon={icon} className={cn("size-4", active && "text-primary")} />
            {label}
          </Link>
        );
      })}
    </nav>
  );
}

/** Horizontal, scrollable nav for small screens. */
function MobileLinks({ items, isActive }: LinksProps) {
  return (
    <nav className="-mx-4 flex gap-1 overflow-x-auto px-4 pb-2 [scrollbar-width:none]" aria-label="Admin">
      {items.map(({ href, label, icon }) => {
        const active = isActive(href);
        return (
          <Link
            key={href}
            href={href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "flex h-8 shrink-0 items-center gap-1.5 rounded-full border px-3 text-xs whitespace-nowrap",
              active ? "border-primary/40 bg-primary/10 text-primary" : "text-muted-foreground",
            )}
          >
            <NavIcon icon={icon} className="size-3.5" />
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
