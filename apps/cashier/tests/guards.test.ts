import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { test } from "node:test";

/*
 * Every page, data address and server action checks who is asking. A new one without a check (or
 * without being named here, with the reason) fails.
 */
const SRC = join(import.meta.dirname, "../src");
const files = (dir: string, name: RegExp): string[] =>
  readdirSync(join(SRC, dir), { recursive: true, encoding: "utf8" })
    .filter((f) => name.test(f))
    .map((f) => join(dir, f));
const read = (f: string) => readFileSync(join(SRC, f), "utf8");

const OPEN_PAGES = new Set(["app/login/page.tsx"]);
const OPEN_ROUTES: Record<string, string> = {
  "app/api/health/route.ts": "says only whether the database answers",
  "app/api/cron/qr-payments/route.ts": "checks CRON_SECRET",
};
const OPEN_ACTIONS = new Set(["login", "checkStaffId"]);

test("every page asks for a permission", () => {
  const pages = files("app", /(^|\/)page\.tsx$/);
  assert.ok(pages.length > 30);
  for (const f of pages) if (!OPEN_PAGES.has(f)) assert.match(read(f), /await require[A-Z]\w*\(/, `${f} has no permission check`);
});

test("every office page asks for its own permission, not only for a sign-in", () => {
  for (const f of files("app/admin", /(^|\/)page\.tsx$/)) assert.doesNotMatch(read(f), /await requireSession\(/, `${f} lets in anyone signed in`);
});

test("every data address checks who is asking", () => {
  const routes = files("app", /(^|\/)route\.ts$/);
  assert.ok(routes.length > 15);
  for (const f of routes) if (!OPEN_ROUTES[f]) assert.match(read(f), /await getSession\(\)/, `${f} has no sign-in check`);
  for (const f of files("app/api/admin", /(^|\/)route\.ts$/)) assert.match(read(f), /!can\(session\.access, "/, `${f} has no permission check`);
  assert.match(read("app/api/cron/qr-payments/route.ts"), /CRON_SECRET/);
});

test("every server action checks who is asking", () => {
  let count = 0;
  for (const f of files("actions", /\.ts$/)) {
    const [head, ...actions] = read(f).split(/\nexport async function /);
    assert.match(head, /^"use server";/, relative(SRC, f));
    for (const a of actions) {
      count++;
      const name = /^\w+/.exec(a)![0];
      if (OPEN_ACTIONS.has(name)) continue;
      const body = a.split("\n}\n")[0];
      // `step` (qr-orders) starts with assertChangesOrders for the two actions that call it.
      assert.match(
        body,
        /await assert(Permission|Super|StockLocker|SheetEditor|CashRules|Session|PinAccount|Counter|ChangesOrders|OrderOffice)\(|return step\(|await getSession\(\)/,
        `${f}: ${name} has no permission check`,
      );
    }
  }
  assert.ok(count > 100);
  assert.match(
    read("actions/qr-orders.ts"),
    /async function step\([^\n]*\n\s*return runAction\(async \(\) => \{\n\s*const \{[^}]*\} = await assertChangesOrders\(\);/,
  );
});
