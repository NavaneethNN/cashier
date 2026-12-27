import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { credentialChangeBuckets, loginBuckets, pinSetupBuckets } from "../src/lib/auth/limits";
import { isSameOrigin } from "../src/lib/same-origin";
import { contentSecurityPolicy, securityHeaders } from "../src/lib/security-headers";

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

/** Called by other servers, not by a browser with our cookie: they prove themselves with a signature instead. */
const SIGNED_WEBHOOKS = [join("qr", "razorpay", "route.ts")];

/** Every route handler that changes data checks the origin (server actions get it from Next.js). */
test("every POST/PUT/PATCH/DELETE route handler calls isSameOrigin (signed webhooks check their signature)", () => {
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
  for (const f of writers) {
    const source = readFileSync(f, "utf8");
    if (SIGNED_WEBHOOKS.some((w) => f.endsWith(w))) {
      assert.match(source, /x-razorpay-signature/, f);
      assert.doesNotMatch(source, /getSession|cookies\(/, `${f} must not act on a signed-in session`);
    } else assert.match(source, /isSameOrigin\(request\.headers\)/, f);
  }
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

/* ---------------- Security headers ---------------- */

const directives = (csp: string) => new Map(csp.split("; ").map((d) => [d.split(" ")[0], d.split(" ").slice(1)]));

test("production CSP keeps everything to this site and blocks framing, plugins and foreign forms", () => {
  const csp = directives(contentSecurityPolicy());
  assert.deepEqual(csp.get("default-src"), ["'self'"]);
  assert.deepEqual(csp.get("frame-ancestors"), ["'none'"]);
  assert.deepEqual(csp.get("object-src"), ["'none'"]);
  assert.deepEqual(csp.get("base-uri"), ["'self'"]);
  assert.deepEqual(csp.get("form-action"), ["'self'"]);
  assert.deepEqual(csp.get("connect-src"), ["'self'"]);
  assert.ok(!csp.get("script-src")!.includes("'unsafe-eval'"), "no eval in production");
  assert.ok(csp.has("upgrade-insecure-requests"));
  for (const [name, sources] of csp) {
    for (const s of sources) assert.ok(!s.startsWith("http") && s !== "*", `${name} allows ${s}`);
  }
});

test("dev CSP allows eval for React's dev tools; preview CSP allows only Vercel's toolbar", () => {
  assert.ok(directives(contentSecurityPolicy({ dev: true })).get("script-src")!.includes("'unsafe-eval'"));
  const preview = directives(contentSecurityPolicy({ preview: true }));
  assert.ok(preview.get("script-src")!.includes("https://vercel.live"));
  assert.ok(!preview.get("script-src")!.includes("'unsafe-eval'"));
  assert.deepEqual(preview.get("frame-ancestors"), ["'none'"]);
});

test("every response gets the security headers", () => {
  const keys = securityHeaders().map((x) => x.key);
  for (const k of ["Content-Security-Policy", "X-Frame-Options", "X-Content-Type-Options", "Referrer-Policy", "Permissions-Policy", "Strict-Transport-Security", "Cross-Origin-Opener-Policy"]) {
    assert.ok(keys.includes(k), k);
  }
});

test("only the guest ordering pages may load Razorpay Checkout", () => {
  const guest = directives(contentSecurityPolicy({ guest: true }));
  for (const name of ["script-src", "frame-src", "connect-src", "img-src"]) assert.ok(guest.get(name)!.includes("https://*.razorpay.com"), name);
  assert.deepEqual(guest.get("frame-ancestors"), ["'none'"]);
  assert.ok(!guest.get("script-src")!.includes("'unsafe-eval'"));
  assert.ok(!JSON.stringify(securityHeaders()).includes("razorpay"), "staff and office pages stay closed");
  const value = (key: string, guest: boolean) => securityHeaders({ guest }).find((x) => x.key === key)!.value;
  // Bank pages open in a pop-up that reports back to the page.
  assert.equal(value("Cross-Origin-Opener-Policy", true), "same-origin-allow-popups");
  assert.equal(value("Cross-Origin-Opener-Policy", false), "same-origin");
});
