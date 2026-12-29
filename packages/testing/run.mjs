/*
 * npm run test:db — runs every workspace's tests-db/ against a throwaway PostgreSQL database.
 * TEST_DATABASE_URL names a local server to use (CI does this); without it, one is started in
 * Docker and stopped again. The .env files are never read, so real data can't be touched.
 * Arguments pick test files by name: npm run test:db -- cash
 */
import { execFileSync, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { globSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { readMigrationFiles } from "drizzle-orm/migrator";
import pg from "pg";
import { assertLocal, onServer } from "./src/local.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "../..");
const template = `kgtest_${randomBytes(5).toString("hex")}`;
let container = null;

async function connect(url) {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  return client;
}

function startServer() {
  try {
    container = execFileSync(
      "docker",
      [
        "run",
        "--rm",
        "-d",
        "-e",
        "POSTGRES_PASSWORD=test",
        "-p",
        "127.0.0.1::5432",
        "--tmpfs",
        "/var/lib/postgresql/data",
        "postgres:17-alpine",
        "-c",
        "fsync=off",
      ],
      { encoding: "utf8" },
    ).trim();
  } catch {
    throw new Error("Couldn't start PostgreSQL in Docker. Start Docker, or set TEST_DATABASE_URL to a local PostgreSQL server.");
  }
  const address = execFileSync("docker", ["port", container, "5432/tcp"], { encoding: "utf8" }).trim().split("\n")[0];
  return `postgres://postgres:test@${address}/postgres`;
}

async function ready(url) {
  for (let left = 60; ; left--) {
    try {
      return await connect(url);
    } catch (error) {
      if (left === 0) throw error;
      await new Promise((r) => setTimeout(r, 500));
    }
  }
}

/** The whole migration history, one statement at a time as npm run db:migrate applies it. */
async function migrate(url) {
  const client = await connect(url);
  try {
    for (const { sql } of readMigrationFiles({ migrationsFolder: join(root, "packages/db/drizzle") }))
      for (const statement of sql) if (statement.trim()) await client.query(statement);
  } finally {
    await client.end();
  }
}

/** Runs one workspace's test files, from its folder so its tsconfig paths apply. */
const test = (cwd, files, url) =>
  new Promise((resolve) => {
    const args = ["--import", "tsx", "--import", pathToFileURL(join(here, "src/register.mjs")).href, "--test", ...files];
    spawn(process.execPath, args, { cwd, stdio: "inherit", env: { ...process.env, KG_TEST_TEMPLATE_URL: url } }).on("close", (code) => resolve(code ?? 1));
  });

let admin = null;
let failed = false;
try {
  if (process.env.TEST_DATABASE_URL) assertLocal(process.env.TEST_DATABASE_URL);
  const server = process.env.TEST_DATABASE_URL ?? startServer();
  admin = await ready(server);
  await admin.query(`CREATE DATABASE "${template}"`);
  const url = onServer(server, template);
  await migrate(url);

  const wanted = process.argv.slice(2);
  let ran = 0;
  for (const dir of globSync("{apps,packages}/*/tests-db", { cwd: root }).sort()) {
    const cwd = join(root, dirname(dir));
    const files = globSync("tests-db/**/*.test.ts", { cwd }).filter((f) => wanted.length === 0 || wanted.some((w) => basename(f).includes(w)));
    if (files.length === 0) continue;
    ran += files.length;
    if ((await test(cwd, files, url)) !== 0) failed = true;
  }
  if (ran === 0) throw new Error("No database tests found.");
} catch (error) {
  console.error(error);
  failed = true;
} finally {
  if (container) {
    await admin?.end().catch(() => {});
    execFileSync("docker", ["stop", "-t", "1", container], { stdio: "ignore" });
  } else if (admin) {
    // The template and the test files' copies of it: only names this run made up.
    const { rows } = await admin.query("SELECT datname FROM pg_database WHERE starts_with(datname, $1)", [template]);
    for (const { datname } of rows) await admin.query(`DROP DATABASE IF EXISTS "${datname}" WITH (FORCE)`);
    await admin.end();
  }
}
process.exit(failed ? 1 : 0);
