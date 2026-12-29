"use client";

import { useEffect, useSyncExternalStore } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Banknote, Bell, Building2, ClipboardCheck, FileSpreadsheet, House, Layers, type LucideIcon, PackageCheck, ReceiptText, X } from "lucide-react";
import { cn } from "cn";
import { buttonVariants } from "@kg/ui/button";
import type { Attention } from "@/lib/qr/attention";
import { SECTION_COOKIE, SECTION_COOKIE_SECONDS } from "@/lib/qr/section-cookie";
import { ORDERS_PATH } from "@/lib/permissions";
import { activeTab, hasWorkBar, isOrdersScreen, type WorkTab, type WorkTabKey } from "@/lib/work-tabs";
import { useChime } from "./qr/use-chime";
import { useWaitingOrders } from "./qr/use-waiting-orders";

const ICON: Record<WorkTabKey, LucideIcon> = { home: House, orders: ReceiptText, count: ClipboardCheck, cash: Banknote, office: Building2 };

/**
 * The bar at the bottom. Its height is `--work-bar` (packages/ui/src/globals.css), which the pages'
 * own bottom bars sit on; the keypad covers it. On a computer the office pages have their side menu instead.
 */
export function WorkTabs({ tabs, orders, announce }: { tabs: WorkTab[]; orders: boolean; announce: boolean }) {
  const path = usePathname();
  const here = hasWorkBar(path);
  const waiting = useWaitingOrders(orders && here);
  if (!here) return null;
  const active = activeTab(tabs, path);
  const office = path.startsWith("/admin");
  return (
    <>
      {announce && <NewOrderBanner waiting={waiting} quiet={isOrdersScreen(path)} office={office} />}
      {tabs.length > 0 && (
        <>
          <div aria-hidden className="h-(--work-bar) shrink-0 print:hidden" />
          <nav
            aria-label="My work"
            data-work-bar={office ? "phone" : "all"}
            data-testid="work-bar"
            className={cn("fixed inset-x-0 bottom-0 z-30 h-(--work-bar) border-t bg-card pb-[env(safe-area-inset-bottom)] print:hidden", office && "lg:hidden")}
          >
            <div className="mx-auto flex h-full max-w-3xl">
              {tabs.map((t) => {
                const Icon = t.area === "closing" ? FileSpreadsheet : ICON[t.key];
                const on = t.key === active;
                const count = t.key === "orders" ? waiting.length : 0;
                return (
                  <Link
                    key={t.key}
                    href={t.href}
                    aria-current={on ? "page" : undefined}
                    data-testid={`work-tab-${t.key}`}
                    className={cn(
                      "relative flex min-w-0 flex-1 flex-col items-center justify-center gap-0.5 px-1 text-xs font-medium outline-none focus-visible:bg-muted",
                      on ? "text-primary" : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {on && <span className="absolute inset-x-3 top-0 h-0.5 rounded-full bg-primary" aria-hidden />}
                    <span className="relative">
                      <Icon className="size-5" aria-hidden />
                      {count > 0 && (
                        <span
                          className="absolute -top-1.5 left-3 min-w-4.5 rounded-full bg-destructive px-1 text-center text-[11px] leading-4.5 font-bold text-white tabular-nums"
                          data-testid="work-orders-count"
                        >
                          {count}
                          <span className="sr-only"> waiting</span>
                        </span>
                      )}
                    </span>
                    <span className="max-w-full truncate">{t.label}</span>
                  </Link>
                );
              })}
            </div>
          </nav>
        </>
      )}
    </>
  );
}

const SEEN = "kgc:qr-seen";
const SEEN_EVENT = "kgc-qr-seen";
const REPEAT_MS = 15_000;

/** The orders already looked at or closed on this tab (their keys, space separated); a reload keeps them. */
const readSeen = () => {
  try {
    return sessionStorage.getItem(SEEN) ?? "";
  } catch {
    return "";
  }
};
function markSeen(waiting: readonly Attention[]) {
  try {
    sessionStorage.setItem(SEEN, waiting.map((w) => w.key).join(" "));
  } catch {}
  window.dispatchEvent(new Event(SEEN_EVENT));
}
function onSeen(onChange: () => void) {
  window.addEventListener(SEEN_EVENT, onChange);
  return () => window.removeEventListener(SEEN_EVENT, onChange);
}

/**
 * Says over any other screen that an order waits, with the sound, until it is opened, closed or
 * taken by someone else. It floats, so nothing moves under the finger and what is typed stays.
 * `quiet` on the Orders screens, which show and ring orders themselves: what is there counts as seen.
 * It sits under the page's header, so Change PIN and Log out stay in reach (`office` pages have a
 * header on phones only).
 */
function NewOrderBanner({ waiting, quiet, office }: { waiting: Attention[]; quiet: boolean; office: boolean }) {
  const seen = useSyncExternalStore(onSeen, readSeen, () => "").split(" ");
  const { on, unlocked, ring } = useChime();
  const unseen = waiting.filter((w) => !seen.includes(w.key));
  const fresh = quiet ? [] : unseen;
  const keys = fresh.map((w) => w.key).join(" ");
  const look = quiet && unseen.length > 0;

  useEffect(() => {
    if (look) markSeen(waiting);
  }, [look, waiting]);

  useEffect(() => {
    if (!keys || !on || !unlocked) return;
    ring();
    const timer = setInterval(ring, REPEAT_MS);
    return () => clearInterval(timer);
  }, [keys, on, unlocked, ring]);

  if (fresh.length === 0) return null;
  const group = fresh.find((w) => w.kind === "batch");
  const added = fresh.filter((w) => w.kind === "new");
  const first = group ?? added[0] ?? fresh[0];
  const isNew = first.kind !== "ready";
  const same = first.kind === "new" ? added.length : fresh.filter((w) => w.kind === first.kind).length;
  const Icon = group ? Layers : isNew ? Bell : PackageCheck;
  const title = group
    ? "Interval group ready"
    : first.kind === "new"
      ? same > 1
        ? `${same} new orders`
        : "New order"
      : same > 1
        ? `${same} orders ready to pick up`
        : "Ready to pick up";
  return (
    <aside
      role="status"
      className={cn(
        "fixed inset-x-2 z-50 mx-auto flex max-w-xl items-center gap-2.5 rounded-xl border-2 bg-card p-2.5 shadow-xl print:hidden",
        office ? "top-27 lg:top-2" : "top-18",
        isNew ? "border-amber-400" : "border-emerald-600",
      )}
      data-testid="new-order-banner"
    >
      <span
        className={cn(
          "flex size-10 shrink-0 items-center justify-center rounded-full",
          isNew ? "bg-amber-100 text-amber-700" : "bg-emerald-50 text-emerald-700",
        )}
      >
        <Icon className="size-5" aria-hidden />
      </span>
      <p className="min-w-0 flex-1">
        <span className="block font-semibold">{title}</span>
        <span className="block truncate text-sm text-muted-foreground">{group ? group.place : `#${first.number} · ${first.place}`}</span>
      </p>
      <Link
        href={ORDERS_PATH}
        onClick={() => {
          // The Orders screen opens on the section this order is in.
          if (first.section) document.cookie = `${SECTION_COOKIE}=${first.section}; path=/; max-age=${SECTION_COOKIE_SECONDS}; samesite=lax`;
          markSeen(waiting);
        }}
        className={cn(buttonVariants({ size: "lg" }), "h-11 px-4")}
        data-testid="new-order-open"
      >
        Open
      </Link>
      <button
        type="button"
        onClick={() => markSeen(waiting)}
        aria-label="Close"
        className="flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-lg text-muted-foreground hover:bg-muted"
      >
        <X className="size-5" />
      </button>
    </aside>
  );
}
