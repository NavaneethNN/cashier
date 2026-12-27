import { neon } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-http";
import { migrate } from "drizzle-orm/neon-http/migrator";
import { requireEnv } from "@kg/config/env";

async function main() {
  const url = process.env.DATABASE_URL_UNPOOLED || requireEnv("DATABASE_URL");
  const db = drizzle({ client: neon(url) });
  console.log(`Applying migrations to ${new URL(url).host} ...`);
  await migrate(db, { migrationsFolder: "./drizzle" });
  console.log("Migrations applied.");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
