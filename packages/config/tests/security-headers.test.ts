import { test } from "node:test";
import assert from "node:assert/strict";
import { contentSecurityPolicy, securityHeaders } from "../src/security-headers";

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
  assert.ok(
    directives(contentSecurityPolicy({ dev: true }))
      .get("script-src")!
      .includes("'unsafe-eval'"),
  );
  const preview = directives(contentSecurityPolicy({ preview: true }));
  assert.ok(preview.get("script-src")!.includes("https://vercel.live"));
  assert.ok(!preview.get("script-src")!.includes("'unsafe-eval'"));
  assert.deepEqual(preview.get("frame-ancestors"), ["'none'"]);
});

test("every response gets the security headers", () => {
  const keys = securityHeaders().map((x) => x.key);
  for (const k of [
    "Content-Security-Policy",
    "X-Frame-Options",
    "X-Content-Type-Options",
    "Referrer-Policy",
    "Permissions-Policy",
    "Strict-Transport-Security",
    "Cross-Origin-Opener-Policy",
  ]) {
    assert.ok(keys.includes(k), k);
  }
});

test("USB is closed unless the app prints tickets on USB printers", () => {
  const policy = (usb: boolean) => securityHeaders({ usb }).find((x) => x.key === "Permissions-Policy")!.value;
  assert.match(policy(false), /usb=\(\)/);
  assert.match(policy(true), /usb=\(self\)/);
});

test("only an app that asks for it may load Razorpay Checkout", () => {
  const guest = directives(contentSecurityPolicy({ razorpay: true }));
  for (const name of ["script-src", "frame-src", "connect-src", "img-src"]) assert.ok(guest.get(name)!.includes("https://*.razorpay.com"), name);
  assert.deepEqual(guest.get("frame-ancestors"), ["'none'"]);
  assert.ok(!guest.get("script-src")!.includes("'unsafe-eval'"));
  assert.ok(!JSON.stringify(securityHeaders()).includes("razorpay"), "staff and office pages stay closed");
  const value = (key: string, razorpay: boolean) => securityHeaders({ razorpay }).find((x) => x.key === key)!.value;
  // Bank pages open in a pop-up that reports back to the page.
  assert.equal(value("Cross-Origin-Opener-Policy", true), "same-origin-allow-popups");
  assert.equal(value("Cross-Origin-Opener-Policy", false), "same-origin");
});
