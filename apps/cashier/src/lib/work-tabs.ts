/**
 * The tabs at the bottom of the screen for floor staff whose role has more than one job (pure,
 * shared by the server and the browser). Pages and actions check permissions themselves.
 */
import { type Access, type Area, can, menuAreas, MY_CASH_PATH, ORDERS_PATH, seesAllOrders } from "./permissions";

export type WorkTabKey = "home" | "orders" | "count" | "cash" | "office";
export type WorkTab = { key: WorkTabKey; label: string; href: string; /** The one office page the tab opens. */ area?: Area };

/** Gets orders as part of the floor's work (a section's), unlike the office, which oversees every section's. */
export const takesOrders = (access: Access) => can(access, "qr_orders") && !seesAllOrders(access);

/** The office pages of someone who also works on the floor: Orders is the floor's. */
export const officeWork = (access: Access, qrOn: boolean) => menuAreas(access, qrOn).filter((a) => a.key !== "qr_orders");

/**
 * Home and one tab per job; none with a single job, or for the office, which has its own menu.
 * `counting`: the slugs of the sections they count today.
 */
export function workTabs(access: Access, { qrOn, counting }: { qrOn: boolean; counting: readonly string[] }): WorkTab[] {
  if (!access.onRoster && !takesOrders(access)) return [];
  const home = access.onRoster ? "/staff" : "/admin";
  const office = officeWork(access, qrOn);
  const jobs: WorkTab[] = [];
  if (qrOn && takesOrders(access)) jobs.push({ key: "orders", label: "Orders", href: ORDERS_PATH });
  // With several sections the person picks one on My duties.
  if (access.countsStock && counting.length > 0)
    jobs.push({ key: "count", label: "Count", href: counting.length === 1 ? `/staff/${counting[0]}` : "/staff#count" });
  if (access.declaresCash) jobs.push({ key: "cash", label: "Cash", href: access.onRoster ? "/staff/cash" : MY_CASH_PATH });
  if (office.length === 1)
    jobs.push({ key: "office", label: office[0].key === "closing" ? "Closing" : office[0].label, href: office[0].href, area: office[0].key });
  // Off the roster, Home is the office dashboard, which already lists them.
  else if (office.length > 1 && access.onRoster) jobs.push({ key: "office", label: "Office", href: "/admin" });
  return jobs.length > 1 || (jobs.length === 1 && office.length > 1) ? [{ key: "home", label: "Home", href: home }, ...jobs] : [];
}

const under = (path: string, base: string) => path === base || path.startsWith(`${base}/`);

/** Which of the tabs a page belongs to. */
export function activeTab(tabs: readonly WorkTab[], path: string): WorkTabKey | null {
  const key: WorkTabKey | null =
    path === "/staff"
      ? "home"
      : under(path, ORDERS_PATH)
        ? "orders"
        : under(path, "/staff/cash") || under(path, MY_CASH_PATH)
          ? "cash"
          : under(path, "/staff")
            ? "count"
            : path === "/admin" && tabs.some((t) => t.key === "home" && t.href === path)
              ? "home"
              : under(path, "/admin")
                ? "office"
                : null;
  return tabs.some((t) => t.key === key) ? key : null;
}

/** The bar shows on the staff and office pages, not on the sign-in page. */
export const hasWorkBar = (path: string) => under(path, "/staff") || under(path, "/admin");
/** The Orders screens show and ring new orders themselves. */
export const isOrdersScreen = (path: string) => under(path, ORDERS_PATH) || under(path, "/admin/orders");
