/**
 * The office menu (pure, shared by the server and the browser): the links a role opens, split
 * into named sections. A link a role cannot open is left out, and a section with no links left
 * for that role is left out too, so nobody sees an empty heading.
 *
 * Pages and actions still check permissions themselves; this only decides what the menu shows.
 */
import { type Access, type Area, can, hasOffice, menuAreas, MY_CASH_PATH, ORDERS_PATH } from "./permissions";

/** The menu's sections, top to bottom. The first has no heading. */
export const MENU_SECTIONS = [
  { key: "home", label: "" },
  { key: "daily", label: "Daily work" },
  // Only while Admin → Settings → QR ordering is on.
  { key: "qr", label: "QR ordering" },
  { key: "team", label: "Staff & shifts" },
  { key: "stock", label: "Stock setup" },
  { key: "records", label: "Records" },
  { key: "system", label: "App settings" },
] as const;

export type MenuSectionKey = (typeof MENU_SECTIONS)[number]["key"];

/** Which section each office area's link sits in. Every area must have one. */
export const AREA_SECTION: Record<Area, MenuSectionKey> = {
  roster: "daily",
  closing: "daily",
  opening: "daily",
  cash: "daily",
  staff: "team",
  shifts: "team",
  products: "stock",
  sections: "stock",
  qr_orders: "qr",
  qr_menu: "qr",
  qr_upsell: "qr",
  qr_sales: "qr",
  qr_screens: "qr",
  activity: "records",
  audit: "records",
  settings: "system",
  test_mode: "system",
};

/** Order of the links inside a section (areas not listed keep their AREAS order, after these). */
const SECTION_ORDER: Partial<Record<MenuSectionKey, readonly string[]>> = {
  daily: ["/admin/roster", "/admin/opening", "/admin/closing", "/admin/cash"],
  qr: ["/admin/orders", "/admin/qr-menu", "/admin/upsell", "/admin/screens", "/admin/qr-sales", "/admin/payments"],
  team: ["/admin/staff", "/admin/roles", "/admin/shifts"],
  stock: ["/admin/products", "/admin/categories", "/admin/sections"],
  system: ["/admin/settings", "/admin/test-mode"],
};

/** An icon name the menu component turns into an icon: an area key or one of the extra pages. */
export type MenuIcon = Area | "my_shift" | "dashboard" | "my_cash" | "categories" | "roles" | "payments";

export type MenuItem = { href: string; label: string; icon: MenuIcon };
export type MenuSection = { key: MenuSectionKey; label: string; items: MenuItem[] };

/** The menu for a role, in sections: only what it opens (the QR pages only while QR ordering is on), and only sections with something in them. */
export function adminMenu(access: Access, qrOn = false): MenuSection[] {
  const byKey = new Map<MenuSectionKey, MenuItem[]>(MENU_SECTIONS.map((s) => [s.key, []]));
  const add = (section: MenuSectionKey, item: MenuItem) => byKey.get(section)!.push(item);

  if (access.onRoster) add("home", { href: "/staff", label: "My shift", icon: "my_shift" });
  // Floor staff take orders on the staff screen, not on an office page.
  if (qrOn && access.onRoster && can(access, "qr_orders")) add("home", { href: ORDERS_PATH, label: "Orders", icon: "qr_orders" });
  if (hasOffice(access)) add("home", { href: "/admin", label: "Dashboard", icon: "dashboard" });
  // People on the roster declare on their staff pages.
  if (access.declaresCash && !access.onRoster) add("home", { href: MY_CASH_PATH, label: "My Cash", icon: "my_cash" });

  for (const a of menuAreas(access, qrOn)) {
    const section = AREA_SECTION[a.key];
    add(section, { href: a.href, label: a.label, icon: a.key });
    // Categories are a tab under Products; without Products they get their own page.
    if (a.key === "closing" && !can(access, "products")) add("stock", { href: "/admin/categories", label: "Categories", icon: "categories" });
    if (a.key === "staff" && access.isSuper) add("team", { href: "/admin/roles", label: "Roles", icon: "roles" });
  }
  // The Razorpay account is for super admins only.
  if (qrOn && access.isSuper) add("qr", { href: "/admin/payments", label: "Payments", icon: "payments" });

  return MENU_SECTIONS.flatMap(({ key, label }) => {
    const items = byKey.get(key)!;
    if (items.length === 0) return [];
    const order = SECTION_ORDER[key];
    if (order) {
      const rank = (href: string) => (order.includes(href) ? order.indexOf(href) : order.length);
      items.sort((x, y) => rank(x.href) - rank(y.href));
    }
    return [{ key, label, items }];
  });
}
