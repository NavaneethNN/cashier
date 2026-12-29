/*
 * Loaded before each database test file (node --import). It lets the real server code run outside
 * Next.js, against the throwaway database: the database client and Next's request functions are
 * swapped for the ones in this folder, everything else is the app's own code.
 */
import { randomBytes } from "node:crypto";
import { registerHooks } from "node:module";
import pg from "pg";
import { assertLocal, onServer } from "./local.mjs";

const template = process.env.KG_TEST_TEMPLATE_URL;
if (!template) throw new Error("Run the database tests with: npm run test:db");
assertLocal(template);

let url = template;
// Each test file is a process of its own and gets its own copy of the migrated database, so files
// can run at the same time. (Node's test runner loads this too, but touches no data.) run.mjs drops them.
if (process.env.NODE_TEST_CONTEXT) {
  const from = new URL(template).pathname.slice(1);
  const name = `${from}_${randomBytes(6).toString("hex")}`;
  const client = new pg.Client({ connectionString: onServer(template, "postgres") });
  await client.connect();
  await client.query(`CREATE DATABASE "${name}" TEMPLATE "${from}"`);
  await client.end();
  url = onServer(template, name);
}

// Real environment variables win over the .env files, so nothing here can reach a real database or Razorpay.
Object.assign(process.env, {
  DATABASE_URL: url,
  DATABASE_URL_UNPOOLED: url,
  AUTH_SECRET: "only-for-tests-only-for-tests-only-for-tests",
  QR_SECRET_KEY: Buffer.alloc(32, 7).toString("base64"),
  BUSINESS_DAY_START_HOUR: "6",
  RAZORPAY_API_URL: "http://127.0.0.1:9",
});

const here = (file) => new URL(file, import.meta.url).href;
const SWAPPED = {
  "@kg/db": here("./db.ts"),
  "server-only": here("./stubs/empty.ts"),
  "next/cache": here("./stubs/next-cache.ts"),
  "next/headers": here("./stubs/next-headers.ts"),
  "next/server": here("./stubs/next-server.ts"),
};

registerHooks({
  resolve: (specifier, context, next) => next(Object.hasOwn(SWAPPED, specifier) ? SWAPPED[specifier] : specifier, context),
});
