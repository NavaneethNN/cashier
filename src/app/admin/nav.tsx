"use client";

import Link, { useLinkStatus } from "next/link";
import { useSelectedLayoutSegment } from "next/navigation";
import { Suspense } from "react";
import { Activity, Boxes, ClipboardList, Loader2, CalendarClock, Clock, FileSpreadsheet, FlaskConical, LayoutDashboard, LayoutGrid, Banknote, ScrollText, Settings, Users, Wallet } from "lucide-react";
import { cn } from "cn";
import type { LucideIcon } from "lucide-react";

/** The link's icon, swapped for a spinner while the page it opens is loading. */
function NavIcon({ icon: Icon, className }: { icon: LucideIcon; className?: string }) {
  const { pending } = useLinkStatus();
  return pending ? <Loader2 className={cn(className, "animate-spin text-primary")} aria-hidden /> : <Icon className={className} aria-hidden />;
}

/** `segment` is the first path segment under /admin (null for the dashboard). */
export const ADMIN_NAV = [
  { href: "/admin", segment: null, label: "Dashboard", icon: LayoutDashboard },
  { href: "/admin/roster", segment: "roster", label: "Duty Roster", icon: CalendarClock },
  { href: "/admin/shifts", segment: "shifts", label: "Shifts", icon: Clock },
  { href: "/admin/staff", segment: "staff", label: "Staff", icon: Users },
  { href: "/admin/products", segment: "products", label: "Products", icon: Boxes },
  { href: "/admin/sections", segment: "sections", label: "Sections", icon: LayoutGrid },
  { href: "/admin/closing", segment: "closing", label: "Stock Closing", icon: FileSpreadsheet },
  { href: "/admin/opening", segment: "opening", label: "Physical Opening", icon: ClipboardList },
  { href: "/admin/cash", segment: "cash", label: "Cash & Card", icon: Wallet },
  { href: "/admin/activity", segment: "activity", label: "Staff Activity", icon: Activity },
  { href: "/admin/audit", segment: "audit", label: "Audit Logs", icon: ScrollText },
  { href: "/admin/test-mode", segment: "test-mode", label: "Test Mode", icon: FlaskConical },
  { href: "/admin/settings", segment: "settings", label: "Settings", icon: Settings },
] as const;

/** Duty officers only: their own cash closing (no stock counting), placed right after the dashboard. */
const MY_CASH = { href: "/admin/my-cash", segment: "my-cash", label: "My Cash", icon: Banknote } as const;

const navFor = (officer: boolean) => (officer ? [ADMIN_NAV[0], MY_CASH, ...ADMIN_NAV.slice(1)] : ADMIN_NAV);

type Current = string | null | undefined;

/**
 * The active highlight depends on the URL, which is runtime data on dynamic
 * routes, so the links render in the static shell and the highlight streams in.
 */
export function SidebarNav({ officer = false }: { officer?: boolean }) {
  return (
    <Suspense fallback={<SidebarLinks current={undefined} officer={officer} />}>
      <WithSegment render={(current) => <SidebarLinks current={current} officer={officer} />} />
    </Suspense>
  );
}

export function MobileNav({ officer = false }: { officer?: boolean }) {
  return (
    <Suspense fallback={<MobileLinks current={undefined} officer={officer} />}>
      <WithSegment render={(current) => <MobileLinks current={current} officer={officer} />} />
    </Suspense>
  );
}

function WithSegment({ render }: { render: (current: Current) => React.ReactNode }) {
  return render(useSelectedLayoutSegment());
}

function SidebarLinks({ current, officer }: { current: Current; officer: boolean }) {
  return (
    <nav className="grid gap-1" aria-label="Admin">
      {navFor(officer).map(({ href, segment, label, icon: Icon }) => {
        const active = current === segment;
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
            <NavIcon icon={Icon} className={cn("size-4", active && "text-primary")} />
            {label}
          </Link>
        );
      })}
    </nav>
  );
}

/** Horizontal, scrollable nav for small screens. */
function MobileLinks({ current, officer }: { current: Current; officer: boolean }) {
  return (
    <nav className="-mx-4 flex gap-1 overflow-x-auto px-4 pb-2 [scrollbar-width:none]" aria-label="Admin">
      {navFor(officer).map(({ href, segment, label, icon: Icon }) => {
        const active = current === segment;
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
            <NavIcon icon={Icon} className="size-3.5" />
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
