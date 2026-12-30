import { test } from "node:test";
import assert from "node:assert/strict";
import { lastEditAfterSubmit, timeBeside } from "../src/lib/closing-edits";

const at = (hhmm: string) => new Date(`2026-12-30T${hhmm}:00+05:30`);
const submitted = at("14:03");

test("30 Dec 2026: a closing edited after it was submitted shows the latest edit", () => {
  const edits = [
    { at: at("14:20"), by: "LAVANYA" },
    { at: at("15:10"), by: "NAVANEETH NN" },
    { at: at("14:45"), by: "JOTHIMANI K" },
  ];
  assert.deepEqual(lastEditAfterSubmit(submitted, edits), { at: at("15:10"), by: "NAVANEETH NN" });
});

test("no edits, or only edits from before the closing was submitted, show nothing", () => {
  assert.equal(lastEditAfterSubmit(submitted, []), null);
  assert.equal(lastEditAfterSubmit(submitted, [{ at: at("11:30"), by: "Opening edit" }]), null);
});

test("a count without a submitted closing has no edit to show", () => {
  assert.equal(lastEditAfterSubmit(null, [{ at: at("15:00"), by: "X" }]), null);
});

test("a correction logged in the same moment as the submission is the submission, not an edit", () => {
  const sameMoment = new Date(submitted.getTime() + 2_000);
  assert.equal(lastEditAfterSubmit(submitted, [{ at: sameMoment, by: "Admin" }]), null);
  const later = new Date(submitted.getTime() + 60_000);
  assert.deepEqual(lastEditAfterSubmit(submitted, [{ at: later, by: "Admin" }]), { at: later, by: "Admin" });
});

test("the submitted time beside an edit drops the date when both are on the same day", () => {
  assert.equal(timeBeside(submitted, at("16:18")), "02:03 pm");
  assert.match(timeBeside(submitted, new Date("2026-12-31T10:00:00+05:30")), /^30-12-2026, 02:03 pm$/);
});
