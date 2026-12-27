import { test } from "node:test";
import assert from "node:assert/strict";
import { adminMenu, AREA_SECTION, MENU_SECTIONS } from "../src/lib/admin-menu";
import { type Access, AREAS, cleanAccess, type Permissions } from "../src/lib/permissions";

const role = (a: Partial<Access> & { permissions?: Permissions } = {}): Access =>
  cleanAccess({ isSuper: false, permissions: {}, onRoster: false, countsStock: false, declaresCash: false, teamLeader: false, locksStock: false, ...a });

const everything = Object.fromEntries(AREAS.map((a) => [a.key, "EDIT"])) as Permissions;
const superAdmin = role({ isSuper: true });
const officer = role({ permissions: { ...everything, activity: "READ", audit: "READ" }, declaresCash: true, locksStock: true });
const cre = role({ onRoster: true, countsStock: true, declaresCash: true });
const store = role({ permissions: { closing: "EDIT", opening: "EDIT" } });

/** "Section: link, link | Section: link" for easy comparison. */
const show = (a: Access) =>
  adminMenu(a)
    .map((s) => `${s.label || "-"}: ${s.items.map((i) => i.label).join(", ")}`)
    .join(" | ");

test("super admin sees every link once, in named sections", () => {
  assert.equal(
    show(superAdmin),
    "-: Dashboard | Daily work: Duty Roster, Physical Opening, Stock Closing, Cash & Card | Staff & shifts: Staff, Roles, Shifts | Stock setup: Products, Sections | Records: Staff Activity, Audit Logs | App settings: Settings, Test Mode",
  );
  const hrefs = adminMenu(superAdmin).flatMap((s) => s.items.map((i) => i.href));
  assert.equal(new Set(hrefs).size, hrefs.length);
  for (const a of AREAS) assert.ok(hrefs.includes(a.href), a.href);
});

test("duty officer: same sections, no Roles (super admins only), and My Cash", () => {
  assert.equal(
    show(officer),
    "-: Dashboard, My Cash | Daily work: Duty Roster, Physical Opening, Stock Closing, Cash & Card | Staff & shifts: Staff, Shifts | Stock setup: Products, Sections | Records: Staff Activity, Audit Logs | App settings: Settings, Test Mode",
  );
});

test("store: only the sections it opens; Categories move to Stock setup without Products", () => {
  assert.equal(show(store), "-: Dashboard | Daily work: Physical Opening, Stock Closing | Stock setup: Categories");
});

test("CRE on the roster: just My shift, no empty headings", () => {
  assert.equal(show(cre), "-: My shift");
});

test("a section with nothing open for the role does not show", () => {
  const reader = role({ permissions: { audit: "READ" } });
  assert.equal(show(reader), "-: Dashboard | Records: Audit Logs");
  assert.deepEqual(adminMenu(role()), []);
  for (const a of [superAdmin, officer, cre, store, reader]) for (const s of adminMenu(a)) assert.ok(s.items.length > 0);
});

test("every area has a section that exists", () => {
  const keys = new Set<string>(MENU_SECTIONS.map((s) => s.key));
  for (const a of AREAS) assert.ok(keys.has(AREA_SECTION[a.key]), a.key);
});
