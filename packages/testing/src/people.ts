import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { SignJWT } from "jose";
import { db } from "@kg/db";
import { roles, sections, sessions, staffDayTeams, staffShifts, users, workShifts } from "@kg/db/schema";
import { withCookies } from "./request";

/** The starting roles the migrations make. */
type RoleKey = "super_admin" | "duty_officer" | "tl" | "cre" | "store";

export type Person = {
  id: string;
  name: string;
  /** Runs code signed in as this person. */
  does: <T>(run: () => Promise<T>) => Promise<T>;
};

let nextStaffId = 1000;

/** Adds someone with one of the starting roles, signed in. */
export async function addPerson(name: string, role: RoleKey): Promise<Person> {
  const [r] = await db.select({ id: roles.id }).from(roles).where(eq(roles.key, role));
  const [user] = await db
    .insert(users)
    .values({ username: String(nextStaffId++), fullName: name, roleId: r!.id })
    .returning({ id: users.id });
  const sid = randomUUID();
  const expiresAt = new Date(Date.now() + 3_600_000);
  await db.insert(sessions).values({ id: sid, userId: user!.id, expiresAt });
  // The app's own cookie (apps/cashier/src/lib/auth/token.ts).
  const token = await new SignJWT({ sid })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(expiresAt)
    .sign(new TextEncoder().encode(process.env.AUTH_SECRET));
  return { id: user!.id, name, does: (run) => withCookies({ kgc_session: token }, run) };
}

/** The section with this address name, made if the migrations didn't. */
export async function section(slug: string, name: string, flags: { countsStock?: boolean; declaresCash?: boolean } = {}): Promise<string> {
  const [row] = await db
    .insert(sections)
    .values({ slug, name, ...flags })
    .onConflictDoUpdate({ target: sections.slug, set: { name, ...flags } })
    .returning({ id: sections.id });
  return row!.id;
}

/** Puts someone on the roster of a day, on a shift that is open whatever the time is now. */
export async function roster(person: Person, businessDate: string, sectionId: string, worksAs: "MORNING" | "EVENING" = "MORNING"): Promise<void> {
  const shift = `ALWAYS_${worksAs}`;
  await db
    .insert(workShifts)
    .values({ id: shift, name: `All day (${worksAs})`, shortName: worksAs.slice(0, 3), startMinute: 6 * 60, endMinute: 6 * 60 - 1, worksAs })
    .onConflictDoNothing();
  await db.insert(staffShifts).values({ businessDate, userId: person.id, shift });
  await db.insert(staffDayTeams).values({ businessDate, userId: person.id, sectionId });
}
