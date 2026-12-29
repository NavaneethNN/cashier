import assert from "node:assert/strict";
import { before, test } from "node:test";
import { eq } from "drizzle-orm";
import { db } from "@kg/db";
import { auditLogs, qrCategories, qrMenuItems, qrMenuItemSizes, qrUpsells } from "@kg/db/schema";
import { addPerson, type Person } from "@kg/testing/people";
import { guestUpsells } from "@kg/qr/upsell-store";
import { deleteUpsell, saveUpsell, setUpsellActive } from "@/actions/upsell";

/* Admin → Upsell: who may set rules, what a rule may say, and which rules guests get. */

let owner: Person;
let officer: Person;
let fries: string, paneer: string, coke: string, small: string, big: string;

before(async () => {
  owner = await addPerson("Owner", "super_admin");
  officer = await addPerson("Officer", "duty_officer");
  const [cat] = await db.insert(qrCategories).values({ name: "Snacks", displayOrder: 1 }).returning({ id: qrCategories.id });
  const item = async (name: string, pricePaise: number, displayOrder: number) =>
    (await db.insert(qrMenuItems).values({ categoryId: cat!.id, name, pricePaise, displayOrder }).returning({ id: qrMenuItems.id }))[0]!.id;
  fries = await item("Peri-Peri French Fries", 22000, 1);
  paneer = await item("Signature Paneer Loaded Fries", 25000, 2);
  coke = await item("Coke", 19000, 3);
  const sizes = await db
    .insert(qrMenuItemSizes)
    .values([
      { menuItemId: coke, name: "450 ml", pricePaise: 19000, displayOrder: 1 },
      { menuItemId: coke, name: "650 ml", pricePaise: 21000, displayOrder: 2 },
    ])
    .returning({ id: qrMenuItemSizes.id });
  [small, big] = [sizes[0]!.id, sizes[1]!.id];
});

const rule = (over: Partial<Parameters<typeof saveUpsell>[0]> = {}) => ({
  sourceItemId: fries,
  sourceSizeId: null,
  targetItemId: paneer,
  targetSizeId: null,
  action: "replace" as const,
  headline: "",
  ...over,
});

test("a role without Upsell can't add a rule; the owner can, once per item", async () => {
  const refused = await officer.does(() => saveUpsell(rule()));
  assert.equal(refused.ok, false);
  assert.equal((await owner.does(() => saveUpsell(rule()))).ok, true);
  const again = await owner.does(() => saveUpsell(rule({ targetItemId: coke, targetSizeId: big, action: "add" })));
  assert.ok(!again.ok && /already has a suggestion/.test(again.error));
  assert.equal(
    (await owner.does(() => saveUpsell(rule({ sourceItemId: coke, sourceSizeId: small, targetItemId: coke, targetSizeId: big, headline: "Go bigger?" })))).ok,
    true,
  );
  const audited = await db.select().from(auditLogs).where(eq(auditLogs.action, "QR_UPSELL_CREATED"));
  assert.equal(audited.length, 2);
});

test("rules that can't work are refused", async () => {
  const noSize = await owner.does(() => saveUpsell(rule({ sourceItemId: paneer, targetItemId: coke })));
  assert.ok(!noSize.ok && /Pick which size of Coke/.test(noSize.error));
  const same = await owner.does(() => saveUpsell(rule({ sourceItemId: coke, sourceSizeId: big, targetItemId: coke, targetSizeId: big })));
  assert.ok(!same.ok && /other than what the guest added/.test(same.error));
});

test("guests get only active rules on items on the menu", async () => {
  let rules = await guestUpsells();
  assert.equal(rules.length, 2);
  const sized = rules.find((r) => r.from.itemId === coke)!;
  assert.deepEqual(sized.to, { itemId: coke, sizeId: big });
  assert.equal(sized.headline, "Go bigger?");
  assert.equal(rules.find((r) => r.from.itemId === fries)!.headline, null, "an empty headline is stored as none");

  // Paused: gone for guests; on again: back.
  assert.equal((await owner.does(() => setUpsellActive({ id: sized.id, active: false }))).ok, true);
  assert.equal((await guestUpsells()).length, 1);
  await owner.does(() => setUpsellActive({ id: sized.id, active: true }));

  // The suggested size taken off the menu, or the suggested item archived: the rule stays, guests don't see it.
  await db.update(qrMenuItemSizes).set({ isActive: false }).where(eq(qrMenuItemSizes.id, big));
  await db.update(qrMenuItems).set({ isActive: false }).where(eq(qrMenuItems.id, paneer));
  rules = await guestUpsells();
  assert.equal(rules.length, 0);
  assert.equal((await db.select().from(qrUpsells)).length, 2);
  await db.update(qrMenuItemSizes).set({ isActive: true }).where(eq(qrMenuItemSizes.id, big));
  await db.update(qrMenuItems).set({ isActive: true }).where(eq(qrMenuItems.id, paneer));

  // Deleted for good.
  const fryRule = (await guestUpsells()).find((r) => r.from.itemId === fries)!;
  assert.equal((await officer.does(() => deleteUpsell({ id: fryRule.id }))).ok, false);
  assert.equal((await owner.does(() => deleteUpsell({ id: fryRule.id }))).ok, true);
  assert.equal((await guestUpsells()).length, 1);
});
