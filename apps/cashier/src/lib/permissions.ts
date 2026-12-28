/**
 * Roles and permissions (pure, shared by the server and the browser).
 *
 * A role (table `roles`, managed in Admin → Roles by super admins) says, for each office
 * area, No access / Read only / Edit, and has switches for the work itself: on the Duty
 * Roster, counts stock, declares own cash, team leader, and locking the stock closing.
 * The Super admin role has everything and cannot be changed or deleted.
 *
 * Counting stock and declaring cash also depend on the section a person is rostered in
 * that day (`sections.counts_stock`, `sections.declares_cash`): both must allow it.
 */
import { cleanSectionIds, ORDER_SECTIONS_KEY, roleOrderSections } from "@kg/qr/routing";

export type Level = "READ" | "EDIT";

/**
 * The office pages a role can open. `read` and `change` say, in plain words, what Read only and
 * Edit let someone do there (shown on Admin → Roles before a level is picked): keep them true to
 * what the pages and actions allow. `change` is absent for pages that are only ever looked at.
 */
export const AREAS = [
  {
    key: "roster",
    group: "daily",
    label: "Duty Roster",
    href: "/admin/roster",
    hint: "Who works where and on which shift",
    edit: true,
    read: "See the roster for any day and download it as a PDF.",
    change: "Set each person's shift, section and week off, copy a day, and fill a date range. Also edits every team's duty sheet.",
  },
  {
    key: "shifts",
    group: "setup",
    label: "Shifts",
    href: "/admin/shifts",
    hint: "Shift timings and closing times",
    edit: true,
    read: "See the shifts, their timings and closing times.",
    change: "Add, change, archive and delete shifts.",
  },
  {
    key: "staff",
    group: "setup",
    label: "Staff",
    href: "/admin/staff",
    hint: "Staff accounts, roles and PINs",
    edit: true,
    read: "See the staff list, each person's role and whether they have a PIN.",
    change: "Add people, change their name, Staff ID and role, set or reset PINs, and disable accounts. Only for roles that open nothing more than their own, and never someone who can also edit staff.",
  },
  {
    key: "products",
    group: "setup",
    label: "Products",
    href: "/admin/products",
    hint: "Products and the sections that count them",
    edit: true,
    read: "See the products and which sections count them.",
    change: "Add and rename products, turn them on or off, put them in sections and set their counting order.",
  },
  {
    key: "sections",
    group: "setup",
    label: "Sections",
    href: "/admin/sections",
    hint: "Section names and what each section does",
    edit: true,
    read: "See the sections and whether each counts stock and takes cash.",
    change: "Rename sections, turn them on or off, and switch stock counting and cash on or off for each.",
  },
  {
    key: "closing",
    group: "daily",
    label: "Stock Closing",
    href: "/admin/closing",
    hint: "Closing sheets, counts, Vista stock reports, categories",
    edit: true,
    read: "See the closing sheets, staff counts and Vista stock reports, and download them.",
    change: "Change closing figures and carry-overs, upload Vista stock reports, correct staff counts, and manage product categories.",
  },
  {
    key: "opening",
    group: "daily",
    label: "Physical Opening",
    href: "/admin/opening",
    hint: "Opening figures and shift products",
    edit: true,
    read: "See the physical opening figures and which products are shift products.",
    change: "Enter and clear physical opening figures, and choose the shift products.",
  },
  {
    key: "cash",
    group: "daily",
    label: "Cash & Card",
    href: "/admin/cash",
    hint: "Everyone's cash, Vista figures, corrections and locking",
    edit: true,
    read: "See everyone's cash and card, Vista figures, vouchers and change cash, and download them.",
    change: "Upload the Vista cash report, enter Vista figures, send corrections, check vouchers, accept change cash, and lock or reopen cash. Never their own.",
  },
  {
    key: "activity",
    group: "records",
    label: "Staff Activity",
    href: "/admin/activity",
    hint: "What staff counted and when",
    edit: false,
    read: "See what each person counted and when.",
  },
  {
    key: "audit",
    group: "records",
    label: "Audit Logs",
    href: "/admin/audit",
    hint: "Every change, who made it and when",
    edit: false,
    read: "See the changes made in the areas this role can open, who made them and when.",
  },
  {
    key: "test_mode",
    group: "records",
    label: "Test Mode",
    href: "/admin/test-mode",
    hint: "Turn test mode on or off, delete test data",
    edit: true,
    read: "See whether test mode is on and how much test data there is.",
    change: "Turn test mode on or off for everyone, and delete all test data.",
  },
  {
    key: "qr_orders",
    group: "qr",
    label: "Orders",
    href: "/admin/orders",
    hint: "QR orders and where each one stands",
    edit: true,
    read: "View orders: what guests ordered, where each order goes and where it stands. Roles on the Duty Roster see only the section they are in that day; office roles see every section, past days and cash to give back. Tie the role to sections below to give it only those.",
    change: "Change order status: accept, make ready and deliver. Also print tickets and pause ordering. Office roles record cash given back to guests.",
  },
  {
    key: "qr_sales",
    group: "qr",
    label: "QR sales",
    href: "/admin/qr-sales",
    hint: "What QR orders sold each day",
    edit: false,
    read: "See each day's QR sales by item, screen and hour, and download them as Excel.",
  },
  {
    key: "qr_menu",
    group: "qr",
    label: "QR menu",
    href: "/admin/qr-menu",
    hint: "What guests can order by QR, prices and sold out",
    edit: true,
    read: "See the QR menu, its prices and which stock products each item uses.",
    change: "Add and change menu items and categories, set prices, mark items sold out, and link them to stock products.",
  },
  {
    key: "qr_screens",
    group: "qr",
    label: "Screens",
    href: "/admin/screens",
    hint: "Screen QR codes, seat layouts and the day's shows",
    edit: true,
    read: "See the screens, their QR codes and seat layouts, and each day's shows.",
    change: "Add and change screens, print their QR codes, and add, copy and cancel shows.",
  },
  {
    key: "settings",
    group: "setup",
    label: "Settings",
    href: "/admin/settings",
    hint: "How the app works for everyone",
    edit: true,
    read: "See how the app is set up.",
    change: "Change the stock operation, open the evening closing early, and set up QR ordering. The cash settings also need Edit on Cash & Card. Affects everyone.",
  },
] as const;

/** How the areas are grouped on Admin → Roles. */
export const AREA_GROUPS = [
  { key: "daily", label: "Daily work" },
  { key: "setup", label: "Setup" },
  { key: "records", label: "Records and testing" },
  { key: "qr", label: "QR ordering" },
] as const;

/** The QR ordering pages: in the menu only while Admin → Settings → QR ordering is on. */
export const QR_AREAS: ReadonlySet<string> = new Set(AREAS.filter((a) => a.group === "qr").map((a) => a.key));

export type Area = (typeof AREAS)[number]["key"];
export type Permissions = Partial<Record<Area, Level>>;

/** What a role lets a person do. */
export type Access = {
  /** The Super admin role: everything, always. */
  isSuper: boolean;
  permissions: Permissions;
  /** On the Duty Roster: gets sections and shifts, and the staff pages. */
  onRoster: boolean;
  /** Counts stock in the section they are rostered in (if that section counts stock). */
  countsStock: boolean;
  /** Declares their own cash and card. */
  declaresCash: boolean;
  /** A team leader: shown as TL on the roster and duty sheets. */
  teamLeader: boolean;
  /** May lock, unlock, close and reopen stock counts and sheets (needs Edit on Stock Closing). */
  locksStock: boolean;
  /** May cancel QR orders; the guest then gets cash back (needs Edit on Orders). */
  cancelsOrders: boolean;
  /** The only sections whose QR orders this role gets, by id. None: the section they are in that day, or every section for a role that isn't on the Duty Roster. */
  orderSections: string[];
};

/** Optional where a role is read or built (roles saved before QR ordering have none). */
type QrSwitches = Partial<Pick<Access, "cancelsOrders" | "orderSections">>;

const AREA_KEYS = new Set<string>(AREAS.map((a) => a.key));
const canEditArea = (key: string) => AREAS.some((a) => a.key === key && a.edit);

/** Stored or submitted permissions, with unknown areas and levels dropped and view-only areas at Read only. */
export function cleanPermissions(raw: unknown): Permissions {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: Permissions = {};
  for (const [key, level] of Object.entries(raw)) {
    if (!AREA_KEYS.has(key) || (level !== "READ" && level !== "EDIT")) continue;
    out[key as Area] = canEditArea(key) ? level : "READ";
  }
  return out;
}

/** The work switches one person can have different from their role. */
export const PERSON_SWITCHES = ["countsStock", "teamLeader", "declaresCash", "locksStock", "cancelsOrders"] as const;
export type PersonSwitch = (typeof PERSON_SWITCHES)[number];

/**
 * Where one person differs from their role (`users.access_changes`). What isn't named follows the
 * role, also when the role is edited later. Being on the Duty Roster always comes from the role.
 */
export type AccessChanges = { permissions?: Partial<Record<Area, Level | "NONE">>; orderSections?: string[] } & Partial<Record<PersonSwitch, boolean>>;

/** Stored changes, with anything unknown dropped; null when nothing is left. */
export function cleanChanges(raw: unknown): AccessChanges | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const out: AccessChanges = {};
  const levels = r.permissions && typeof r.permissions === "object" ? (r.permissions as Record<string, unknown>) : {};
  const permissions: AccessChanges["permissions"] = { ...cleanPermissions(levels) };
  for (const [key, level] of Object.entries(levels)) if (AREA_KEYS.has(key) && level === "NONE") permissions[key as Area] = "NONE";
  if (Object.keys(permissions).length > 0) out.permissions = permissions;
  if (Array.isArray(r.orderSections)) out.orderSections = cleanSectionIds(r.orderSections);
  for (const s of PERSON_SWITCHES) if (typeof r[s] === "boolean") out[s] = r[s];
  return Object.keys(out).length > 0 ? out : null;
}

type StoredAccess = Omit<Access, "permissions" | keyof QrSwitches> & QrSwitches & { permissions: unknown; /** The person's own changes to the role. */ changes?: unknown };

function withChanges({ changes: raw, ...role }: StoredAccess): StoredAccess {
  const changes = cleanChanges(raw);
  if (!changes) return role;
  const { permissions: levels = {}, ...rest } = changes;
  const permissions: Record<string, unknown> = { ...(role.permissions as Record<string, unknown> | null) };
  for (const [area, level] of Object.entries(levels)) {
    if (level === "NONE") delete permissions[area];
    else permissions[area] = level;
  }
  return { ...role, ...rest, permissions };
}

/** What must be stored for `role` to become `wanted`: only the differences that mean something; null when there are none. */
export function changesFrom(role: Access, wanted: Access): AccessChanges | null {
  const permissions: NonNullable<AccessChanges["permissions"]> = {};
  for (const { key } of AREAS) if (role.permissions[key] !== wanted.permissions[key]) permissions[key] = wanted.permissions[key] ?? "NONE";
  const applies: Record<PersonSwitch, boolean> = {
    countsStock: role.onRoster,
    teamLeader: role.onRoster,
    declaresCash: true,
    locksStock: wanted.permissions.closing === "EDIT",
    cancelsOrders: wanted.permissions.qr_orders === "EDIT",
  };
  const out: AccessChanges = { permissions };
  for (const s of PERSON_SWITCHES) if (applies[s] && role[s] !== wanted[s]) out[s] = wanted[s];
  if (wanted.permissions.qr_orders && cleanSectionIds(role.orderSections).join() !== cleanSectionIds(wanted.orderSections).join()) out.orderSections = wanted.orderSections;
  return cleanChanges(out);
}

/** How many things differ from the role. */
export const countChanges = (c: AccessChanges | null) => (c ? Object.keys(c.permissions ?? {}).length + Object.keys(c).filter((k) => k !== "permissions").length : 0);

/** A role's access, with the person's own changes when given, and switches that need something else turned off when it is missing. */
export function cleanAccess(stored: StoredAccess): Access {
  const a = stored.isSuper ? stored : withChanges(stored);
  if (a.isSuper) {
    return {
      isSuper: true,
      permissions: {},
      onRoster: false,
      countsStock: false,
      declaresCash: false,
      teamLeader: false,
      locksStock: true,
      cancelsOrders: true,
      orderSections: [],
    };
  }
  const permissions = cleanPermissions(a.permissions);
  return {
    isSuper: false,
    permissions,
    onRoster: a.onRoster,
    countsStock: a.onRoster && a.countsStock,
    declaresCash: a.declaresCash,
    teamLeader: a.onRoster && a.teamLeader,
    locksStock: permissions.closing === "EDIT" && a.locksStock,
    cancelsOrders: permissions.qr_orders === "EDIT" && a.cancelsOrders === true,
    // Kept inside the stored permissions; a form gives them by themselves.
    orderSections: a.orderSections ? (permissions.qr_orders ? cleanSectionIds(a.orderSections) : []) : roleOrderSections(a.permissions),
  };
}

/** What is stored in `roles.permissions`: the areas, and the sections the role is tied to for orders. */
export const storedPermissions = (a: Access): Record<string, unknown> => ({ ...a.permissions, ...(a.orderSections.length > 0 && { [ORDER_SECTIONS_KEY]: a.orderSections }) });

/** May this role see (READ) or change (EDIT) an area? Edit includes Read. */
export function can(access: Access, area: Area, level: Level = "READ"): boolean {
  if (access.isSuper) return true;
  const has = access.permissions[area];
  return has === "EDIT" || (level === "READ" && has === "READ");
}

/** The areas this role can open, in menu order. */
export const openAreas = (access: Access) => AREAS.filter((a) => can(access, a.key));
/** For someone on the Duty Roster, QR orders are floor work under My duties, not an office page. */
const isFloorWork = (access: Access, area: Area) => area === "qr_orders" && access.onRoster;
/** The areas this role sees in the office menu and on the dashboard: the QR pages only while QR ordering is on. */
export const menuAreas = (access: Access, qrOn: boolean) =>
  openAreas(access)
    .filter((a) => (qrOn || !QR_AREAS.has(a.key)) && !isFloorWork(access, a.key))
    // A role tied to sections works on the staff Orders screen; the office's page is for every section.
    .map((a) => ({ ...a, href: a.key === "qr_orders" && !seesAllOrders(access) ? ORDERS_PATH : a.href }));
/** Uses the office pages (/admin). */
export const hasOffice = (access: Access) => access.isSuper || openAreas(access).some((a) => !isFloorWork(access, a.key));
/** Locks and unlocks the stock closing. */
export const canLockStock = (access: Access) => access.isSuper || (can(access, "closing", "EDIT") && access.locksStock);
/** Cancels QR orders. */
export const canCancelOrders = (access: Access) => access.isSuper || (can(access, "qr_orders", "EDIT") && access.cancelsOrders);
/**
 * Sees the QR orders of every section, and the office's order page (past days, guests' numbers,
 * cash to give back): Orders, for a role that isn't on the Duty Roster or tied to sections. Floor
 * staff see only the section they are in that day, a tied role only its own.
 */
export const seesAllOrders = (access: Access) => access.isSuper || (can(access, "qr_orders") && !access.onRoster && access.orderSections.length === 0);
/** Changes the cash settings in Settings: they decide how Cash & Card works, so both are needed. */
export const canSetCashRules = (access: Access) => can(access, "settings", "EDIT") && can(access, "cash", "EDIT");
/** Changes some team's duty sheet: with Edit on the Duty Roster every team's, a team leader their own. */
export const canAllocate = (access: Access) => can(access, "roster", "EDIT") || (access.onRoster && access.teamLeader);

/**
 * Their PIN is set by an admin, never claimed by whoever types the Staff ID first: anyone whose
 * role opens an office area, declares cash or changes QR orders. The others choose their own.
 */
export const pinSetByAdmin = (access: Access) => hasOffice(access) || access.declaresCash || can(access, "qr_orders", "EDIT");

const LEVEL_RANK = { READ: 1, EDIT: 2 } as const;
const rank = (access: Access, area: Area) => (access.isSuper ? 2 : access.permissions[area] ? LEVEL_RANK[access.permissions[area]] : 0);

/**
 * Does `manager` have at least everything `target` opens: every office area at the same level or
 * higher, and locking the stock closing or cancelling QR orders if `target` does? (Being on the
 * roster, counting and declaring one's own cash open nothing of others and are not compared.) QR
 * orders: every section's only from a manager who sees every section's, and a tied section only from
 * one tied to it too.
 */
export const coversAccess = (manager: Access, target: Access) =>
  manager.isSuper || (!target.isSuper && AREAS.every((a) => rank(target, a.key) <= rank(manager, a.key)) && (!target.locksStock || canLockStock(manager)) && (!target.cancelsOrders || canCancelOrders(manager)) && coversOrders(manager, target));

const coversOrders = (manager: Access, target: Access) =>
  !can(target, "qr_orders") ||
  seesAllOrders(manager) ||
  (!seesAllOrders(target) && (target.orderSections.length > 0 || manager.orderSections.length > 0
    ? target.orderSections.length > 0 && target.orderSections.every((id) => manager.orderSections.includes(id))
    : true));

/**
 * May someone with `manager` add, change, disable or reset the PIN of an account whose role
 * has `target` (or give that role)? A super admin: anyone. With Edit on Staff: only roles
 * that cannot edit staff themselves and open nothing the manager cannot (otherwise they could
 * add an account with more access than their own, set its PIN and sign in with it).
 */
export const canManageRole = (manager: Access, target: Access) =>
  manager.isSuper || (can(manager, "staff", "EDIT") && !can(target, "staff", "EDIT") && coversAccess(manager, target));

export const NO_ACCESS_PATH = "/no-access";
export const MY_CASH_PATH = "/admin/my-cash";
/** The staff Orders screen. */
export const ORDERS_PATH = "/staff/orders";

/** Where a person lands after signing in. */
export function homePath(access: Access): string {
  if (access.onRoster) return "/staff";
  // Only takes one or more sections' orders: straight to them.
  if (access.orderSections.length > 0 && !access.declaresCash && openAreas(access).length === 1) return ORDERS_PATH;
  if (hasOffice(access)) return "/admin";
  return access.declaresCash ? MY_CASH_PATH : NO_ACCESS_PATH;
}

/** One line on what a role does, e.g. "On the roster · Counts stock · 3 areas to edit, 2 read only". */
export function describeAccess(a: Access): string {
  if (a.isSuper) return "Full access to everything";
  const areas = openAreas(a);
  const edit = areas.filter((x) => can(a, x.key, "EDIT")).length;
  const read = areas.length - edit;
  const parts = [
    a.onRoster && "On the roster",
    a.countsStock && "Counts stock",
    a.declaresCash && "Declares own cash",
    a.teamLeader && "Team leader",
    (edit > 0 || read > 0) && [edit > 0 && `${edit} ${edit === 1 ? "area" : "areas"} to edit`, read > 0 && `${read} read only`].filter(Boolean).join(", "),
    a.locksStock && "Locks stock closing",
    a.cancelsOrders && "Cancels QR orders",
    a.orderSections.length > 0 && `QR orders of ${a.orderSections.length} ${a.orderSections.length === 1 ? "section" : "sections"} only`,
  ].filter(Boolean);
  return parts.length ? parts.join(" · ") : "No access to anything yet";
}

/** Names of the stored roles before roles became configurable (old audit entries hold these). */
export const LEGACY_ROLE_LABEL: Record<string, string> = { ADMIN: "Admin", DUTY_OFFICER: "Duty officer", TL: "TL", ASSOCIATE: "CRE", STORE: "Store" };
