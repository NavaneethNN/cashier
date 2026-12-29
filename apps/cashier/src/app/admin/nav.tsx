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
  Sparkles,
  Tags,
  Users,
  Wallet,
} from "lucide-react";
import { cn } from "cn";
import { adminMenu, type MenuIcon, type MenuSection } from "@/lib/admin-menu";
import type { Access, Area } from "@/lib/permissions";

/** The link's icon, swapped for a spinner while the page it opens is loading. */
function NavIcon({ icon: Icon, className }: { icon: LucideIcon; className?: string }) {
  const { pending } = useLinkStatus();
  return pending ? <Loader2 className={cn(className, "animate-spin text-primary")} aria-hidden /> : <Icon className={className} aria-hidden />;
}

const AREA_ICON: Record<Area, LucideIcon> = {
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
  qr_sales: ChartColumn,
  qr_menu: QrCode,
  qr_upsell: Sparkles,
  qr_screens: Clapperboard,
  settings: Settings,
};

const MENU_ICON: Record<MenuIcon, LucideIcon> = {
  ...AREA_ICON,
  my_shift: ClipboardCheck,
  dashboard: LayoutDashboard,
  my_cash: Banknote,
  categories: Tags,
  roles: ShieldCheck,
  payments: CreditCard,
};

/** The first path segment under /admin a link stands for (null for the dashboard, undefined for a link that leaves it). */
const segmentOf = (href: string) => (href === "/admin" ? null : href.startsWith("/admin/") ? href.split("/")[2] : undefined);

/**
 * The active highlight depends on the URL, which is runtime data on dynamic
 * routes, so the links render first and the highlight streams in.
 */
export function AdminNav({ access, kind, qrOn = false }: { access: Access; kind: "sidebar" | "mobile"; qrOn?: boolean }) {
  const Links = kind === "sidebar" ? SidebarLinks : MobileLinks;
  const sections = adminMenu(access, qrOn);
  return (
    <Suspense fallback={<Links sections={sections} isActive={() => false} />}>
      <WithSegment render={(current) => <Links sections={sections} isActive={(href) => segmentOf(href) === current} />} />
    </Suspense>
  );
}

function WithSegment({ render }: { render: (current: string | null) => React.ReactNode }) {
  return render(useSelectedLayoutSegment());
}

type LinksProps = { sections: MenuSection[]; isActive: (href: string) => boolean };

function SidebarLinks({ sections, isActive }: LinksProps) {
  return (
    <nav className="grid gap-4" aria-label="Admin">
      {sections.map(({ key, label, items }) => {
        const headingId = `admin-nav-${key}`;
        return (
          <div key={key} role="group" aria-labelledby={label ? headingId : undefined} className="grid gap-1" data-nav-section={key}>
            {label && (
              <p id={headingId} className="px-3 pb-0.5 text-[11px] font-semibold tracking-wide text-muted-foreground/80 uppercase">
                {label}
              </p>
            )}
            {items.map(({ href, label, icon }) => {
              const active = isActive(href);
              return (
                <Link
                  key={href}
                  href={href}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "flex h-9 items-center gap-2.5 rounded-lg px-3 text-sm transition-colors",
                    active
                      ? "bg-sidebar-accent font-medium text-sidebar-accent-foreground"
                      : "text-muted-foreground hover:bg-sidebar-accent/60 hover:text-foreground",
                  )}
                >
                  <NavIcon icon={MENU_ICON[icon]} className={cn("size-4", active && "text-primary")} />
                  {label}
                </Link>
              );
            })}
          </div>
        );
      })}
    </nav>
  );
}

/** Horizontal, scrollable nav for small screens: the same sections, with a thin line between them. */
function MobileLinks({ sections, isActive }: LinksProps) {
  return (
    <nav className="-mx-4 flex items-center gap-1 overflow-x-auto px-4 pb-2 [scrollbar-width:none]" aria-label="Admin">
      {sections.map(({ key, label, items }, i) => (
        <div key={key} role="group" aria-label={label || undefined} className="flex shrink-0 items-center gap-1" data-nav-section={key}>
          {i > 0 && <span className="mx-1 h-5 w-px shrink-0 bg-border" aria-hidden />}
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
                <NavIcon icon={MENU_ICON[icon]} className="size-3.5" />
                {label}
              </Link>
            );
          })}
        </div>
      ))}
    </nav>
  );
}
