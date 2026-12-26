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
export type Level = "READ" | "EDIT";

export const AREAS = [
  { key: "roster", label: "Duty Roster", href: "/admin/roster", hint: "Who works where and on which shift", edit: true },
  { key: "shifts", label: "Shifts", href: "/admin/shifts", hint: "Shift timings and closing times", edit: true },
  { key: "staff", label: "Staff", href: "/admin/staff", hint: "Staff accounts, roles and PINs", edit: true },
  { key: "products", label: "Products", href: "/admin/products", hint: "Products and the sections that count them", edit: true },
  { key: "sections", label: "Sections", href: "/admin/sections", hint: "Section names and what each section does", edit: true },
  { key: "closing", label: "Stock Closing", href: "/admin/closing", hint: "Closing sheets, counts, Vista stock reports, categories", edit: true },
  { key: "opening", label: "Physical Opening", href: "/admin/opening", hint: "Opening figures and shift products", edit: true },
  { key: "cash", label: "Cash & Card", href: "/admin/cash", hint: "Everyone's cash, Vista figures, corrections and locking", edit: true },
  { key: "activity", label: "Staff Activity", href: "/admin/activity", hint: "What staff counted and when", edit: false },
  { key: "audit", label: "Audit Logs", href: "/admin/audit", hint: "Every change, who made it and when", edit: false },
  { key: "test_mode", label: "Test Mode", href: "/admin/test-mode", hint: "Turn test mode on or off, delete test data", edit: true },
  { key: "settings", label: "Settings", href: "/admin/settings", hint: "How the app works for everyone", edit: true },
] as const;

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
};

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

/** A role's access with switches that need something else turned off when it is missing. */
export function cleanAccess(a: Omit<Access, "permissions"> & { permissions: unknown }): Access {
  if (a.isSuper) return { isSuper: true, permissions: {}, onRoster: false, countsStock: false, declaresCash: false, teamLeader: false, locksStock: true };
  const permissions = cleanPermissions(a.permissions);
  return {
    isSuper: false,
    permissions,
    onRoster: a.onRoster,
    countsStock: a.onRoster && a.countsStock,
    declaresCash: a.declaresCash,
    teamLeader: a.onRoster && a.teamLeader,
    locksStock: permissions.closing === "EDIT" && a.locksStock,
  };
}

/** May this role see (READ) or change (EDIT) an area? Edit includes Read. */
export function can(access: Access, area: Area, level: Level = "READ"): boolean {
  if (access.isSuper) return true;
  const has = access.permissions[area];
  return has === "EDIT" || (level === "READ" && has === "READ");
}

/** The areas this role can open, in menu order. */
export const openAreas = (access: Access) => AREAS.filter((a) => can(access, a.key));
/** Uses the office pages (/admin). */
export const hasOffice = (access: Access) => access.isSuper || openAreas(access).length > 0;
/** Locks and unlocks the stock closing. */
export const canLockStock = (access: Access) => access.isSuper || (can(access, "closing", "EDIT") && access.locksStock);
/** Changes some team's duty sheet: with Edit on the Duty Roster every team's, a team leader their own. */
export const canAllocate = (access: Access) => can(access, "roster", "EDIT") || (access.onRoster && access.teamLeader);

/**
 * Their PIN is set by an admin, never claimed by whoever types the Staff ID first: anyone
 * whose role opens an office area. Roles with only counting and own cash choose their own.
 */
export const pinSetByAdmin = hasOffice;

const LEVEL_RANK = { READ: 1, EDIT: 2 } as const;
const rank = (access: Access, area: Area) => (access.isSuper ? 2 : access.permissions[area] ? LEVEL_RANK[access.permissions[area]] : 0);

/**
 * Does `manager` have at least everything `target` opens: every office area at the same level or
 * higher, and locking the stock closing if `target` locks it? (The floor switches, such as being on
 * the roster or declaring cash, give no office access and are not compared.)
 */
export const coversAccess = (manager: Access, target: Access) =>
  manager.isSuper || (!target.isSuper && AREAS.every((a) => rank(target, a.key) <= rank(manager, a.key)) && (!target.locksStock || canLockStock(manager)));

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

/** Where a person lands after signing in. */
export function homePath(access: Access): string {
  if (access.onRoster) return "/staff";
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
  ].filter(Boolean);
  return parts.length ? parts.join(" · ") : "No access to anything yet";
}

/** Names of the stored roles before roles became configurable (old audit entries hold these). */
export const LEGACY_ROLE_LABEL: Record<string, string> = { ADMIN: "Admin", DUTY_OFFICER: "Duty officer", TL: "TL", ASSOCIATE: "CRE", STORE: "Store" };
