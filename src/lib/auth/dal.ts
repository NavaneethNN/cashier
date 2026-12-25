import "server-only";
import { and, asc, eq, gt, sql } from "drizzle-orm";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { db } from "@/db";
import { sectionAssignments, sections, sectionStaff, sessions, staffDayTeams, staffShifts, users } from "@/db/schema";
import { countableSectionIds } from "@/lib/allocation";
import { canCountOnRoster, isPermanentSection, rosterOnly } from "@/lib/roster";
import { countsStock } from "@/lib/constants";
import { isTestMode } from "@/lib/data/mode";
import { getBusinessDate } from "@/lib/dates";
import { WEEK_OFF } from "@/lib/shifts";
import { type AdminRole, declaresCash, editsCategories, editsClosing, isAdminRole, isStaffRole, type StaffRole, usesPin } from "@/lib/roles";
import { SESSION_COOKIE, canAllocate, homePath, verifyToken } from "./token";

type Base = { sessionId: string; userId: string; username: string; fullName: string };
/** The admin or a duty officer (the admin pages). */
export type AdminSession = Base & { role: AdminRole };
export type StaffSession = Base & { role: StaffRole };
/** The store person (physical openings and the Stock Closing). */
export type StoreSession = Base & { role: "STORE" };
export type Session = AdminSession | StaffSession | StoreSession;
/** Works on the Stock Closing: the admin, a duty officer or the store person. */
export type ClosingSession = AdminSession | StoreSession;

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
      role: users.role,
      isActive: users.isActive,
    })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(and(eq(sessions.id, token.sid), gt(sessions.expiresAt, new Date())))
    .limit(1);

  if (!row || !row.isActive) return null;
  return { sessionId: token.sid, userId: row.userId, username: row.username, fullName: row.fullName, role: row.role } as Session;
});

/**
 * Sections the staff member is allocated to on a business date (active
 * sections only): the sections the Duty Roster puts them in that day, unless
 * it is their week off. Days before the roster took over (ROSTER_ONLY_FROM)
 * keep what the old duty sheets and the Kitchen's every-day list gave.
 * In test mode: every active section (staff pick one).
 * Cash-only sections (the Box Office) are never counting sections: people
 * there only declare cash, so they get no counting page, receipts or live counts.
 */
export const getCountingSections = cache(async (userId: string, businessDate: string): Promise<CountingSection[]> => {
  if (await isTestMode()) {
    const all = await db
      .select({ id: sections.id, slug: sections.slug, name: sections.name, countOrder: sections.countOrder })
      .from(sections)
      .where(eq(sections.isActive, true))
      .orderBy(asc(sections.name));
    return all.filter((s) => countsStock(s.slug));
  }
  // One query: every active section, with whether the roster (or, before it took over, the day's
  // sheets / the Kitchen's every-day list) places this person there, and whether the day is their week off.
  const rows = await db
    .select({
      id: sections.id,
      slug: sections.slug,
      name: sections.name,
      countOrder: sections.countOrder,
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
    .filter((r) => allowed.has(r.id) && countsStock(r.slug))
    .map(({ id, slug, name, countOrder }) => ({ id, slug, name, countOrder }));
});

/** Clears a stale/revoked cookie and returns to the login page. */
const SIGNED_OUT = "/api/auth/signed-out";

export function sessionHome(session: Session): string {
  return homePath({ role: session.role });
}

/** For pages: the admin's or a duty officer's session, or a redirect. */
export async function requireAdmin(): Promise<AdminSession> {
  const session = await getSession();
  if (!session) redirect(SIGNED_OUT);
  if (!isAdminRole(session.role)) redirect(sessionHome(session));
  return session as AdminSession;
}

/** For pages: a TL or associate session, or a redirect. */
export async function requireStaff(): Promise<StaffSession> {
  const session = await getSession();
  if (!session) redirect(SIGNED_OUT);
  if (!isStaffRole(session.role)) redirect(sessionHome(session));
  return session as StaffSession;
}

/** For pages: the store person's session, or a redirect to their home. */
export async function requireStore(): Promise<StoreSession> {
  const session = await getSession();
  if (!session) redirect(SIGNED_OUT);
  if (session.role !== "STORE") redirect(sessionHome(session));
  return session as StoreSession;
}

/** For pages: the admin, a duty officer or the store person (the Stock Closing and physical openings), or a redirect. */
export async function requireClosingEditor(): Promise<ClosingSession> {
  const session = await getSession();
  if (!session) redirect(SIGNED_OUT);
  if (!editsClosing(session.role)) redirect(sessionHome(session));
  return session as ClosingSession;
}

/** Someone who declares their own cash: a TL, an associate or a duty officer (never the admin). */
export type CashSession = StaffSession | (Base & { role: "DUTY_OFFICER" });

/** For pages: a TL, associate or duty officer session (their own cash), or a redirect to their home. */
export async function requireCashDeclarer(): Promise<CashSession> {
  const session = await getSession();
  if (!session) redirect(SIGNED_OUT);
  if (!declaresCash(session.role)) redirect(sessionHome(session));
  return session as CashSession;
}

/** For pages: admin or TL (duty allocation), or a redirect. */
export async function requireAllocator(): Promise<Session> {
  const session = await getSession();
  if (!session) redirect(SIGNED_OUT);
  if (!canAllocate(session.role)) redirect(sessionHome(session));
  return session;
}

/** For pages: the staff session and the section (by slug) they are allocated to today, or a redirect. */
export async function requireCounter(slug: string): Promise<{ session: StaffSession; section: CountingSection }> {
  const session = await requireStaff();
  const allowed = await getCountingSections(session.userId, getBusinessDate());
  const section = allowed.find((s) => s.slug === slug);
  if (!section) redirect("/staff");
  return { session, section };
}

export class AuthorizationError extends Error {
  constructor(message = "You are not allowed to do that. Please sign in again.") {
    super(message);
    this.name = "AuthorizationError";
  }
}

/** For server actions and route handlers (the admin or a duty officer): throws instead of redirecting. */
export async function assertAdmin(): Promise<AdminSession> {
  const session = await getSession();
  if (!session || !isAdminRole(session.role)) throw new AuthorizationError();
  return session as AdminSession;
}

export async function assertStaff(): Promise<StaffSession> {
  const session = await getSession();
  if (!session || !isStaffRole(session.role)) throw new AuthorizationError();
  return session as StaffSession;
}

/** For actions on the Stock Closing table and physical openings: the admin, a duty officer or the store person. */
export async function assertClosingEditor(): Promise<ClosingSession> {
  const session = await getSession();
  if (!session || !editsClosing(session.role)) throw new AuthorizationError();
  return session as ClosingSession;
}

/** For actions on product categories: the admin, a duty officer or the store person. */
export async function assertCategoryEditor(): Promise<ClosingSession> {
  const session = await getSession();
  if (!session || !editsCategories(session.role)) throw new AuthorizationError();
  return session as ClosingSession;
}

/** For actions on one's own cash: TLs, associates and duty officers (never the admin). */
export async function assertCashDeclarer(): Promise<CashSession> {
  const session = await getSession();
  if (!session || !declaresCash(session.role)) throw new AuthorizationError();
  return session as CashSession;
}

/** For actions on one's own PIN: TLs, associates and duty officers (everyone but the admin). */
export async function assertPinAccount(): Promise<Session> {
  const session = await getSession();
  if (!session || !usesPin(session.role)) throw new AuthorizationError();
  return session;
}

export async function assertAllocator(): Promise<Session> {
  const session = await getSession();
  if (!session || !canAllocate(session.role)) throw new AuthorizationError();
  return session;
}

/** May this session edit a team's sheet for a day? The admin and duty officers edit every sheet; a TL only their team's that day (daily roster). */
export async function canEditSheet(session: Session, sheetId: string, businessDate: string): Promise<boolean> {
  if (isAdminRole(session.role)) return true;
  if (session.role !== "TL") return false;
  const [row] = await db
    .select({ userId: staffDayTeams.userId })
    .from(staffDayTeams)
    .where(
      and(eq(staffDayTeams.userId, session.userId), eq(staffDayTeams.sectionId, sheetId), eq(staffDayTeams.businessDate, businessDate)),
    )
    .limit(1);
  return Boolean(row);
}

/** For server actions: the admin or a TL of the sheet's team that day; throws otherwise. */
export async function assertSheetEditor(sheetId: unknown, businessDate: string): Promise<Session> {
  const session = await assertAllocator();
  if (typeof sheetId !== "string" || !(await canEditSheet(session, sheetId, businessDate))) {
    throw new AuthorizationError("You can only allocate your own team for that day. The admin sets teams on the daily roster.");
  }
  return session;
}

/** Staff member allocated to count `sectionId` today; throws otherwise. */
export async function assertCounter(sectionId: unknown): Promise<{ session: StaffSession; section: CountingSection }> {
  const session = await assertStaff();
  if (typeof sectionId !== "string") throw new AuthorizationError("Invalid section.");
  const allowed = await getCountingSections(session.userId, getBusinessDate());
  const section = allowed.find((s) => s.id === sectionId);
  if (!section) {
    throw new AuthorizationError("You are not on this section today. Ask the admin to set your section on the Duty Roster.");
  }
  return { session, section };
}
