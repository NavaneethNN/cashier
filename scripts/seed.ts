import { requireEnv } from "./env";
import { neon } from "@neondatabase/serverless";
import bcrypt from "bcryptjs";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/neon-http";
import * as schema from "../src/db/schema";
import { BCRYPT_COST, MIN_PASSWORD_LENGTH } from "../src/lib/auth/password-policy";

const SECTIONS = [
  { name: "Gold", slug: "gold" },
  { name: "Lobby", slug: "lobby" },
  { name: "Kitchen", slug: "kitchen" },
  { name: "Lounge", slug: "lounge" },
] as const;

/**
 * Idempotent seed: creates the four sections and five accounts.
 * Existing accounts keep their passwords unless --reset-passwords is passed.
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
  const sectionId = new Map(sectionRows.map((s) => [s.slug, s.id]));
  console.log(`Sections ready: ${sectionRows.map((s) => s.slug).join(", ")}`);

  const accounts = [
    { username: "admin", role: "ADMIN" as const, sectionId: null, env: "SEED_ADMIN_PASSWORD" },
    ...SECTIONS.map((s) => ({
      username: s.slug,
      role: "STAFF" as const,
      sectionId: sectionId.get(s.slug)!,
      env: `SEED_${s.slug.toUpperCase()}_PASSWORD`,
    })),
  ];

  for (const account of accounts) {
    const [existing] = await db
      .select({ id: schema.users.id })
      .from(schema.users)
      .where(eq(schema.users.username, account.username));

    if (existing && !resetPasswords) {
      console.log(`Account exists, unchanged: ${account.username}`);
      continue;
    }

    const passwordHash = await password(account.env);
    if (existing) {
      await db
        .update(schema.users)
        .set({ passwordHash, passwordChangedAt: new Date(), isActive: true })
        .where(eq(schema.users.id, existing.id));
      await db.delete(schema.sessions).where(eq(schema.sessions.userId, existing.id));
      console.log(`Password reset: ${account.username}`);
    } else {
      await db.insert(schema.users).values({
        username: account.username,
        passwordHash,
        role: account.role,
        sectionId: account.sectionId,
      });
      console.log(`Account created: ${account.username}`);
    }
  }

  console.log("Seed complete.");
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
