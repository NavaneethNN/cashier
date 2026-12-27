import "server-only";
import { and, asc, eq, gt, sql } from "drizzle-orm";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { db } from "@/db";
import { roles, sectionAssignments, sections, sectionStaff, sessions, staffDayTeams, staffShifts, users } from "@/db/schema";
import { countableSectionIds } from "@/lib/allocation";
import { canCountOnRoster, isPermanentSection, rosterOnly } from "@/lib/roster";
import { isTestMode } from "@/lib/data/mode";
import { getBusinessDate } from "@/lib/dates";
import { WEEK_OFF } from "@/lib/shifts";
import { type Access, type Area, can, canAllocate, canLockStock, cleanAccess, hasOffice, homePath, type Level } from "@/lib/permissions";
import { SESSION_COOKIE, verifyToken } from "./token";

/** The signed-in person, with what their role lets them do (read fresh on every request). */
export type Session = {
  sessionId: string;
  userId: string;
  username: string;
  fullName: string;
  roleId: string;
  roleName: string;
  access: Access;
  /** The one account that signs in with a username and password (always a super admin). */
  passwordLogin: boolean;
};

/** The columns `accessOf` needs from `roles`. */
export const roleAccessColumns = {
  isSuper: roles.isSuper,
  permissions: roles.permissions,
  onRoster: roles.onRoster,
  countsStock: roles.countsStock,
  declaresCash: roles.declaresCash,
  teamLeader: roles.teamLeader,
  locksStock: roles.locksStock,
  preparesOrders: roles.preparesOrders,
  handsOverOrders: roles.handsOverOrders,
  takesQrPayments: roles.takesQrPayments,
};

/** A section a staff member is allocated to count today. */
export type CountingSection = { id: string; slug: string; name: string; countOrder: string[] };

/**
 * Resolves the signed-in account from the session cookie. Verifies the token
 * signature, then confirms the session row is unexpired and the account is
 * still active — a single indexed query, memoised per request.
 */
export const getSession = cache(async (): Promise<Session | null> => {
  const token = await verifyToken((await cookies()).get(SESSION_COOKIE)?.value);
  if (!token) return null;

  const [row] = await db
    .select({
      userId: users.id,
      username: users.username,
      fullName: users.fullName,
      login: users.role,
      isActive: users.isActive,
      roleId: roles.id,
      roleName: roles.name,
      access: roleAccessColumns,
    })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .innerJoin(roles, eq(roles.id, users.roleId))
    .where(and(eq(sessions.id, token.sid), gt(sessions.expiresAt, new Date())))
    .limit(1);

  if (!row || !row.isActive) return null;
  return {
    sessionId: token.sid,
    userId: row.userId,
    username: row.username,
    fullName: row.fullName,
    roleId: row.roleId,
    roleName: row.roleName,
    access: cleanAccess(row.access),
    passwordLogin: row.login === "ADMIN",
  };
});

/**
 * Sections the staff member is allocated to on a business date (active
 * sections only): the sections the Duty Roster puts them in that day, unless
 * it is their week off. Days before the roster took over (ROSTER_ONLY_FROM)
 * keep what the old duty sheets and the Kitchen's every-day list gave.
 * In test mode: every active section (staff pick one).
 * Only sections that count stock (Admin → Sections); people in the others (the Box
 * Office) get no counting page, receipts or live counts. The caller checks the role.
 */
export const getCountingSections = cache(async (userId: string, businessDate: string): Promise<CountingSection[]> => {
  if (await isTestMode()) {
    const all = await db
      .select({ id: sections.id, slug: sections.slug, name: sections.name, countOrder: sections.countOrder })
      .from(sections)
      .where(and(eq(sections.isActive, true), eq(sections.countsStock, true)))
      .orderBy(asc(sections.name));
    return all;
  }
  // One query: every active section, with whether the roster (or, before it took over, the day's
  // sheets / the Kitchen's every-day list) places this person there, and whether the day is their week off.
  const rows = await db
    .select({
      id: sections.id,
      slug: sections.slug,
      name: sections.name,
      countOrder: sections.countOrder,
      countsStock: sections.countsStock,
      onRoster: sql<boolean>`exists (select 1 from ${staffDayTeams} t where t.section_id = ${sections.id} and t.user_id = ${userId} and t.business_date = ${businessDate})`,
      onSheet: sql<boolean>`exists (select 1 from ${sectionAssignments} a where a.section_id = ${sections.id} and a.user_id = ${userId} and a.business_date = ${businessDate})`,
      fixedMember: sql<boolean>`exists (select 1 from ${sectionStaff} f where f.section_id = ${sections.id} and f.user_id = ${userId})`,
      weekOff: sql<boolean>`exists (select 1 from ${staffShifts} o where o.user_id = ${userId} and o.business_date = ${businessDate} and o.shift = ${WEEK_OFF})`,
    })
    .from(sections)
    .where(eq(sections.isActive, true))
    .orderBy(asc(sections.name));
  const weekOff = rows[0]?.weekOff === true;
  // A permanent Kitchen person with nothing on the roster for the day is in the Kitchen.
  const anyOnRoster = rows.some((r) => r.onRoster);
  const allowed = rosterOnly(businessDate)
    ? new Set(
        rows
          .filter((r) => canCountOnRoster(r.onRoster || (!anyOnRoster && r.fixedMember && isPermanentSection(r.slug)), weekOff))
          .map((r) => r.id),
      )
    : countableSectionIds(rows, weekOff);
  return rows
    .filter((r) => allowed.has(r.id) && r.countsStock)
    .map(({ id, slug, name, countOrder }) => ({ id, slug, name, countOrder }));
});

/** Clears a stale/revoked cookie and returns to the login page. */
export const SIGNED_OUT = "/api/auth/signed-out";

export const sessionHome = (session: Session): string => homePath(session.access);

/** For pages: the session when `allowed`, or a redirect to the person's own home (or the login page). */
export async function requireThat(allowed: (session: Session) => boolean): Promise<Session> {
  const session = await getSession();
  if (!session) redirect(SIGNED_OUT);
  if (!allowed(session)) redirect(sessionHome(session));
  return session;
}

/** For pages: someone whose role may see (or, with EDIT, change) an office area. */
export const requirePermission = (area: Area, level: Level = "READ") => requireThat((s) => can(s.access, area, level));
/** For pages: someone whose role opens at least one office area (the dashboard). */
export const requireOffice = () => requireThat((s) => hasOffice(s.access));
/** For pages: a super admin. */
export const requireSuper = () => requireThat((s) => s.access.isSuper);
/** For pages: someone on the Duty Roster (the staff pages). */
export const requireStaff = () => requireThat((s) => s.access.onRoster);
/** For pages: someone whose role counts stock (practice counting). */
export const requireStockCounter = () => requireThat((s) => s.access.countsStock);
/** For pages: someone who declares their own cash. */
export const requireCashDeclarer = () => requireThat((s) => s.access.declaresCash);
/** For pages: anyone signed in. */
export const requireSession = () => requireThat(() => true);

/** For pages: the staff session and the section (by slug) they are allocated to today, or a redirect. */
export async function requireCounter(slug: string): Promise<{ session: Session; section: CountingSection }> {
  const session = await requireThat((s) => s.access.countsStock);
  const allowed = await getCountingSections(session.userId, getBusinessDate());
  const section = allowed.find((s) => s.slug === slug);
  if (!section) redirect("/staff");
  return { session, section };
}

const SIGN_IN_AGAIN = "You are signed out. Please sign in again.";

export class AuthorizationError extends Error {
  constructor(message = "Your role does not allow this. Ask a super admin if you need it.") {
    super(message);
    this.name = "AuthorizationError";
  }
}

/** For server actions and route handlers: throws instead of redirecting. */
async function assertThat(allowed: (session: Session) => boolean, message?: string): Promise<Session> {
  const session = await getSession();
  if (!session) throw new AuthorizationError(SIGN_IN_AGAIN);
  if (!allowed(session)) throw new AuthorizationError(message);
  return session;
}

/** For actions: someone whose role may change (or, with READ, see) an office area. */
export const assertPermission = (area: Area, level: Level = "EDIT") => assertThat((s) => can(s.access, area, level));
/** For actions: a super admin (roles, and who is a super admin). */
export const assertSuper = () => assertThat((s) => s.access.isSuper, "Only a super admin can do this.");
/** For actions: locks, unlocks, closes and reopens stock counts and sheets. */
export const assertStockLocker = () => assertThat((s) => canLockStock(s.access), "Your role cannot lock or unlock the stock closing.");
/** For actions of someone on the Duty Roster. */
export const assertStaff = () => assertThat((s) => s.access.onRoster);
/** For declaring one's own cash. */
export const assertCashDeclarer = () => assertThat((s) => s.access.declaresCash);
/** For answering something that is one's own (the caller checks whose it is): anyone signed in. */
export const assertSession = () => assertThat(() => true);
/** For actions on one's own PIN: everyone but the username-and-password account. */
export const assertPinAccount = () => assertThat((s) => !s.passwordLogin);

/** May this session edit a team's sheet for a day? With Edit on the Duty Roster every sheet; a team leader only their team's that day (daily roster). */
export async function canEditSheet(session: Session, sheetId: string, businessDate: string): Promise<boolean> {
  if (can(session.access, "roster", "EDIT")) return true;
  if (!canAllocate(session.access)) return false;
  const [row] = await db
    .select({ userId: staffDayTeams.userId })
    .from(staffDayTeams)
    .where(
      and(eq(staffDayTeams.userId, session.userId), eq(staffDayTeams.sectionId, sheetId), eq(staffDayTeams.businessDate, businessDate)),
    )
    .limit(1);
  return Boolean(row);
}

/** For server actions: someone who may edit the sheet's team that day; throws otherwise. */
export async function assertSheetEditor(sheetId: unknown, businessDate: string): Promise<Session> {
  const session = await assertThat((s) => canAllocate(s.access));
  if (typeof sheetId !== "string" || !(await canEditSheet(session, sheetId, businessDate))) {
    throw new AuthorizationError("You can only allocate your own team for that day. The admin sets teams on the daily roster.");
  }
  return session;
}

/** Staff member allocated to count `sectionId` today; throws otherwise. */
export async function assertCounter(sectionId: unknown): Promise<{ session: Session; section: CountingSection }> {
  const session = await assertThat((s) => s.access.countsStock, "Your role does not count stock.");
  if (typeof sectionId !== "string") throw new AuthorizationError("Invalid section.");
  const allowed = await getCountingSections(session.userId, getBusinessDate());
  const section = allowed.find((s) => s.id === sectionId);
  if (!section) {
    throw new AuthorizationError("You are not on this section today. Ask the admin to set your section on the Duty Roster.");
  }
  return { session, section };
}
