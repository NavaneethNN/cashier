import assert from "node:assert/strict";
import { before, test } from "node:test";
import { eq } from "drizzle-orm";
import { db } from "@kg/db";
import { appSettings, auditLogs } from "@kg/db/schema";
import { addPerson, type Person } from "@kg/testing/people";
import { ok, refused } from "@kg/testing/results";
import { setClosingColumn } from "@/actions/closing-columns";
import { CLOSING_COLUMNS_KEY, readClosingColumns } from "@/lib/closing-columns";

/* Admin → Settings → Stock → Closing sheet columns: the never-used columns start hidden, and each one can be shown again. */

let admin: Person;
let staff: Person;

const shownNow = async () => {
  const [row] = await db.select({ value: appSettings.value }).from(appSettings).where(eq(appSettings.key, CLOSING_COLUMNS_KEY));
  return readClosingColumns(row?.value).shown;
};

before(async () => {
  admin = await addPerson("NAVANEETH NN", "super_admin");
  staff = await addPerson("LAVANYA", "cre");
});

test("with nothing saved, every optional column is hidden", async () => {
  assert.deepEqual(await shownNow(), []);
});

test("the admin shows a column and hides it again; each change is in the activity log", async () => {
  await ok(admin.does(() => setClosingColumn({ column: "complimentary", shown: true })));
  assert.deepEqual(await shownNow(), ["complimentary"]);
  const [row] = await db.select({ value: appSettings.value }).from(appSettings).where(eq(appSettings.key, CLOSING_COLUMNS_KEY));
  assert.equal(readClosingColumns(row!.value).byName, "NAVANEETH NN");
  // Pressing it again changes nothing.
  await ok(admin.does(() => setClosingColumn({ column: "complimentary", shown: true })));
  assert.deepEqual(await shownNow(), ["complimentary"]);
  await ok(admin.does(() => setClosingColumn({ column: "returnToStore", shown: true })));
  await ok(admin.does(() => setClosingColumn({ column: "complimentary", shown: false })));
  assert.deepEqual(await shownNow(), ["returnToStore"]);
  const logged = await db.select().from(auditLogs).where(eq(auditLogs.action, "CLOSING_COLUMNS_SETTING")).orderBy(auditLogs.createdAt);
  assert.deepEqual(
    logged.map((a) => a.newValue),
    [
      { column: "Complimentary", shown: true },
      { column: "Return to store", shown: true },
      { column: "Complimentary", shown: false },
    ],
  );
  await ok(admin.does(() => setClosingColumn({ column: "returnToStore", shown: false })));
});

test("two columns turned on at the same moment are both kept", async () => {
  await Promise.all([
    ok(admin.does(() => setClosingColumn({ column: "staffReceipt", shown: true }))),
    ok(admin.does(() => setClosingColumn({ column: "staffRejection", shown: true }))),
    ok(admin.does(() => setClosingColumn({ column: "adjustments", shown: true }))),
  ]);
  assert.deepEqual(await shownNow(), ["adjustments", "staffReceipt", "staffRejection"]);
  await Promise.all([
    ok(admin.does(() => setClosingColumn({ column: "staffReceipt", shown: false }))),
    ok(admin.does(() => setClosingColumn({ column: "adjustments", shown: false }))),
  ]);
  assert.deepEqual(await shownNow(), ["staffRejection"]);
});

test("staff without Edit on Settings, and an unknown column, are refused", async () => {
  await refused(
    staff.does(() => setClosingColumn({ column: "complimentary", shown: true })),
    /./,
  );
  await refused(
    admin.does(() => setClosingColumn({ column: "total", shown: true })),
    /reload/,
  );
  assert.deepEqual(await shownNow(), ["staffRejection"]);
});
