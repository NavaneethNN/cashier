import { test } from "node:test";
import assert from "node:assert/strict";
import { fixedSections, sheetSectionIds, teamSections } from "../src/lib/allocation";
import { SECTION_SLUG_ORDER } from "../src/lib/constants";
import { rosterSections, sectionTone } from "../src/lib/roster";

const sections = [
  { id: "gold", slug: "gold", name: "Gold" },
  { id: "lobby", slug: "lobby", name: "Lobby" },
  { id: "kitchen", slug: "kitchen", name: "Kitchen" },
  { id: "lounge", slug: "lounge", name: "Lounge" },
  { id: "box", slug: "box-office", name: "Box Office", countsStock: false },
];

test("the Box Office is on the roster after Gold, with its own colour", () => {
  assert.deepEqual(
    rosterSections(sections).map((s) => s.slug),
    ["lobby", "lounge", "gold", "box-office", "kitchen"],
  );
  assert.deepEqual(
    rosterSections([...sections].reverse()).map((s) => s.slug),
    ["lobby", "lounge", "gold", "box-office", "kitchen"],
  );
  // Inactive: left off the roster like any section.
  assert.equal(
    rosterSections([...sections.slice(0, 4), { ...sections[4], isActive: false }]).some((s) => s.slug === "box-office"),
    false,
  );
  const tone = sectionTone("box-office");
  assert.notDeepEqual(tone, sectionTone("unknown-section"));
  for (const slug of ["lobby", "lounge", "gold", "kitchen"]) assert.notEqual(tone.on, sectionTone(slug).on);
  assert.ok(SECTION_SLUG_ORDER.includes("box-office"));
});

test("the Box Office is never an every-day Kitchen-style section or on a duty sheet", () => {
  assert.deepEqual(
    fixedSections(sections).map((s) => s.id),
    ["kitchen"],
  );
  assert.deepEqual(
    teamSections(sections).map((t) => t.section.id),
    ["lobby", "gold"],
  );
  for (const t of teamSections(sections)) assert.equal(sheetSectionIds(t.section.id, t.kind, sections).includes("box"), false);
});
