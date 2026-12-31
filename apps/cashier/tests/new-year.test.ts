import { test } from "node:test";
import assert from "node:assert/strict";
import { firstName, istToday, NEW_YEAR, newYearButtonOn, newYearKey, newYearOn } from "../src/lib/new-year";

test("the New Year starts at midnight in India, not at the 6 AM business cut-over", () => {
  assert.equal(istToday(new Date("2026-12-31T18:29:59Z")), "2026-12-31");
  assert.equal(istToday(new Date("2026-12-31T18:30:00Z")), "2027-01-01");
});

test("the greeting shows from 1 to 7 January only", () => {
  assert.equal(newYearOn("2026-12-31"), false);
  assert.equal(newYearOn(NEW_YEAR.from), true);
  assert.equal(newYearOn("2027-01-04"), true);
  assert.equal(newYearOn(NEW_YEAR.until), true);
  assert.equal(newYearOn("2027-01-08"), false);
  assert.equal(newYearOn("2028-01-01"), false);
});

test("each person has their own 'closed today' key", () => {
  assert.notEqual(newYearKey("a"), newYearKey("b"));
  assert.ok(newYearKey("a").includes(String(NEW_YEAR.year)));
});

test("greets by a tidy first name", () => {
  assert.equal(firstName("SANDHIYA SANDHIYA"), "Sandhiya");
  assert.equal(firstName("  raj kishore "), "Raj");
  assert.equal(firstName("Faizal"), "Faizal");
  assert.equal(firstName(""), "");
  assert.equal(firstName(null), "");
  assert.equal(firstName("1234"), "");
});

test("the floating button stays off pages with their own bottom bar or sheet grid", () => {
  assert.equal(newYearButtonOn("/staff"), true);
  assert.equal(newYearButtonOn("/admin"), true);
  assert.equal(newYearButtonOn("/admin/staff"), true);
  assert.equal(newYearButtonOn("/staff/lobby"), false);
  assert.equal(newYearButtonOn("/staff/cash"), false);
  assert.equal(newYearButtonOn("/staff/orders"), false);
  assert.equal(newYearButtonOn("/admin/closing"), false);
  assert.equal(newYearButtonOn("/admin/my-cash"), false);
  assert.equal(newYearButtonOn("/admin/opening/x"), false);
  assert.equal(newYearButtonOn("/administrator"), false);
  assert.equal(newYearButtonOn("/login"), false);
});
