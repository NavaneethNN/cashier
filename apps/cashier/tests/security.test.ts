import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { credentialChangeBuckets, loginBuckets, pinSetupBuckets } from "../src/lib/auth/limits";
import { isSameOrigin } from "../src/lib/same-origin";

const h = (entries: Record<string, string>) => new Headers(entries);

/* ---------------- CSRF: same-origin check for POST route handlers ---------------- */

test("isSameOrigin accepts a request whose Origin is this host", () => {
  assert.equal(isSameOrigin(h({ host: "cashier.example", origin: "https://cashier.example" })), true);
  // Behind Vercel's proxy the public host is in x-forwarded-host.
  assert.equal(isSameOrigin(h({ host: "internal", "x-forwarded-host": "cashier.example", origin: "https://cashier.example" })), true);
});

test("isSameOrigin refuses other sites, look-alikes and opaque origins", () => {
  for (const origin of ["https://evil.example", "https://cashier.example.evil.example", "http://cashier.example:8080", "null", "not a url"]) {
    assert.equal(isSameOrigin(h({ host: "cashier.example", origin })), false, origin);
  }
});

test("isSameOrigin without Origin trusts only the browser's Sec-Fetch-Site same-origin", () => {
  assert.equal(isSameOrigin(h({ host: "cashier.example", "sec-fetch-site": "same-origin" })), true);
  for (const site of ["same-site", "cross-site", "none"]) assert.equal(isSameOrigin(h({ host: "cashier.example", "sec-fetch-site": site })), false, site);
  assert.equal(isSameOrigin(h({ host: "cashier.example" })), false, "no browser signal at all");
  assert.equal(isSameOrigin(h({ origin: "https://cashier.example" })), false, "no host");
});

/** Every route handler that changes data checks the origin (server actions get it from Next.js). */
test("every POST/PUT/PATCH/DELETE route handler calls isSameOrigin", () => {
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) walk(path);
      else if (name === "route.ts") files.push(path);
    }
  };
  walk(join(__dirname, "..", "src", "app"));
  const writers = files.filter((f) => /export (async )?function (POST|PUT|PATCH|DELETE)\b/.test(readFileSync(f, "utf8")));
  assert.ok(writers.length >= 4, `found ${writers.length} writing routes`);
  for (const f of writers) assert.match(readFileSync(f, "utf8"), /isSameOrigin\(request\.headers\)/, f);
});

/* ---------------- PIN guessing limits ---------------- */

test("sign-in has a daily per-account cap on top of the 15-minute ones", () => {
  const buckets = loginBuckets("1.2.3.4", "1001");
  const daily = buckets.find((b) => b.key === "day-u:1001");
  assert.ok(daily, "daily bucket");
  assert.equal(daily.windowMs, 24 * 60 * 60 * 1000);
  assert.ok(daily.limit <= 50, "few enough tries a day that 10,000 PINs take months");
  assert.ok((daily.lockMs ?? 0) >= 60 * 60 * 1000);
  // The ip+username bucket stays first: a successful sign-in clears only that one.
  assert.equal(buckets[0].key, "ip:1.2.3.4|u:1001");
  assert.ok(buckets.some((b) => b.key === "u:1001" && b.limit === 20));
  assert.ok(buckets.some((b) => b.key === "ip:1.2.3.4" && b.limit === 30));
});

test("choosing a first PIN keeps its own per-IP bucket and the account's 15-minute one", () => {
  const keys = pinSetupBuckets("1.2.3.4", "1001").map((b) => b.key);
  assert.deepEqual(keys, ["ip:1.2.3.4|u:1001", "u:1001", "setup-ip:1.2.3.4"]);
});

test("checking the current PIN or password before changing it is throttled per account", () => {
  const [short, daily] = credentialChangeBuckets("user-1");
  assert.equal(short.key, "change:user-1");
  assert.equal(short.limit, 5);
  assert.equal(daily.key, "day-change:user-1");
  assert.equal(daily.windowMs, 24 * 60 * 60 * 1000);
});
