import "server-only";
import { and, asc, eq, gt } from "drizzle-orm";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { db } from "@/db";
import { sectionAssignments, sections, sessions, staffDayTeams, users } from "@/db/schema";
import { isTestMode } from "@/lib/data/mode";
import { getBusinessDate } from "@/lib/dates";
import { SESSION_COOKIE, canAllocate, homePath, verifyToken } from "./token";

type Base = { sessionId: string; userId: string; username: string; fullName: string };
export type AdminSession = Base & { role: "ADMIN" };
export type StaffSession = Base & { role: "TL" | "ASSOCIATE" };
export type Session = AdminSession | StaffSession;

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
 * sections only). In test mode: every active section (staff pick one).
 */
export const getCountingSections = cache(async (userId: string, businessDate: string): Promise<CountingSection[]> => {
  if (await isTestMode()) {
    return db
      .select({ id: sections.id, slug: sections.slug, name: sections.name, countOrder: sections.countOrder })
      .from(sections)
      .where(eq(sections.isActive, true))
      .orderBy(asc(sections.name));
  }
  return db
    .select({ id: sections.id, slug: sections.slug, name: sections.name, countOrder: sections.countOrder })
    .from(sectionAssignments)
    .innerJoin(sections, eq(sections.id, sectionAssignments.sectionId))
    .where(
      and(
        eq(sectionAssignments.userId, userId),
        eq(sectionAssignments.businessDate, businessDate),
        eq(sections.isActive, true),
      ),
    )
    .orderBy(asc(sections.name));
});

/** Clears a stale/revoked cookie and returns to the login page. */
const SIGNED_OUT = "/api/auth/signed-out";

export function sessionHome(session: Session): string {
  return homePath({ role: session.role });
}

/** For pages: the admin session, or a redirect. */
export async function requireAdmin(): Promise<AdminSession> {
  const session = await getSession();
  if (!session) redirect(SIGNED_OUT);
  if (session.role !== "ADMIN") redirect(sessionHome(session));
  return session;
}

/** For pages: a TL or associate session, or a redirect. */
export async function requireStaff(): Promise<StaffSession> {
  const session = await getSession();
  if (!session) redirect(SIGNED_OUT);
  if (session.role === "ADMIN") redirect(sessionHome(session));
  return session;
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

/** For server actions and route handlers: throws instead of redirecting. */
export async function assertAdmin(): Promise<AdminSession> {
  const session = await getSession();
  if (session?.role !== "ADMIN") throw new AuthorizationError();
  return session;
}

export async function assertStaff(): Promise<StaffSession> {
  const session = await getSession();
  if (!session || session.role === "ADMIN") throw new AuthorizationError();
  return session;
}

export async function assertAllocator(): Promise<Session> {
  const session = await getSession();
  if (!session || !canAllocate(session.role)) throw new AuthorizationError();
  return session;
}

/** May this session edit a team's sheet for a day? The admin edits every sheet; a TL only their team's that day (daily roster). */
export async function canEditSheet(session: Session, sheetId: string, businessDate: string): Promise<boolean> {
  if (session.role === "ADMIN") return true;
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
    throw new AuthorizationError("You are not allocated to this section today. Ask your TL to update the duty allocation.");
  }
  return { session, section };
}
