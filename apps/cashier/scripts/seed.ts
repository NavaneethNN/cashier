import { requireEnv } from "@kg/config/env";
import { neon } from "@neondatabase/serverless";
import bcrypt from "bcryptjs";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/neon-http";
import * as schema from "@kg/db/schema";
import { BCRYPT_COST, MIN_PASSWORD_LENGTH } from "../src/lib/auth/password-policy";

const SECTIONS = [
  { name: "Gold", slug: "gold", countsStock: true, declaresCash: true },
  { name: "Lobby", slug: "lobby", countsStock: true, declaresCash: true },
  // Changed later in Admin → Sections.
  { name: "Kitchen", slug: "kitchen", countsStock: true, declaresCash: false },
  { name: "Lounge", slug: "lounge", countsStock: true, declaresCash: true },
  { name: "Box Office", slug: "box-office", countsStock: false, declaresCash: true },
] as const;

/**
 * Idempotent seed: creates the sections (four counting sections and the cash-only
 * Box Office) and the admin account.
 * The admin keeps their password unless --reset-passwords is passed.
 */
async function main() {
  const resetPasswords = process.argv.includes("--reset-passwords");
  const db = drizzle({ client: neon(requireEnv("DATABASE_URL")), schema });

  const password = (name: string) => {
    const value = requireEnv(name);
    if (value.length < MIN_PASSWORD_LENGTH) {
      throw new Error(`${name} must be at least ${MIN_PASSWORD_LENGTH} characters`);
    }
    return bcrypt.hash(value, BCRYPT_COST);
  };

  const sectionRows = await db
    .insert(schema.sections)
    .values(SECTIONS.map((s) => ({ ...s })))
    .onConflictDoUpdate({ target: schema.sections.slug, set: { isActive: true } })
    .returning({ id: schema.sections.id, slug: schema.sections.slug });
  console.log(`Sections ready: ${sectionRows.map((s) => s.slug).join(", ")}`);

  // The single admin account. Staff are added by the admin in the app.
  const [admin] = await db
    .select({ id: schema.users.id })
    .from(schema.users)
    .where(eq(schema.users.role, "ADMIN"));
  if (admin && !resetPasswords) {
    console.log("Admin exists, unchanged.");
  } else if (admin) {
    await db
      .update(schema.users)
      .set({ passwordHash: await password("SEED_ADMIN_PASSWORD"), passwordChangedAt: new Date(), isActive: true })
      .where(eq(schema.users.id, admin.id));
    await db.delete(schema.sessions).where(eq(schema.sessions.userId, admin.id));
    console.log("Admin password reset.");
  } else {
    // The Super admin role comes with the migrations (0029).
    const [superRole] = await db.select({ id: schema.roles.id }).from(schema.roles).where(eq(schema.roles.isSuper, true));
    if (!superRole) throw new Error("No Super admin role: run the migrations first (npm run db:migrate)");
    await db.insert(schema.users).values({
      roleId: superRole.id,
      username: "admin",
      fullName: "Administrator",
      passwordHash: await password("SEED_ADMIN_PASSWORD"),
      role: "ADMIN",
    });
    console.log("Admin account created: admin");
  }

  console.log("Seed complete.");
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
