import assert from "node:assert/strict";
import { before, describe, test } from "node:test";
import { and, eq } from "drizzle-orm";
import type { ActionResult } from "@kg/core/action";
import { addDays, getBusinessDate } from "@kg/core/dates";
import { db } from "@kg/db";
import { auditLogs, cashDeclarationDenominations, cashDeclarations, cashReconciliations, cashRequests } from "@kg/db/schema";
import { meanwhile } from "@kg/testing/meanwhile";
import { addPerson, type Person, roster, section } from "@kg/testing/people";
import {
  approveCashEdit,
  cancelCashRequest,
  confirmCashLock,
  requestCashEdit,
  requestCashLock,
  requestCashLockAll,
  saveVistaFigures,
  setCashLockApproval,
  submitCash,
} from "@/actions/cash";

/* Cash & card from the staff member's count to the locked record, with the database's own rules. */

const today = getBusinessDate();
/** Notes are keyed by their value in paise: 2 x 500 + 15 in coins = ₹1,015 cash, ₹250 card. */
const FIGURES = { notes: { "50000": "2" }, coins: "15", card: "250" };
const CASH = 1015_00;
const CARD = 250_00;

let lobby: string;
let officer: Person;
let other: Person;

const ok = async (result: Promise<ActionResult<unknown>>) => {
  const r = await result;
  assert.ok(r.ok, r.ok ? "" : r.error);
  return r;
};
const refused = async (result: Promise<ActionResult<unknown>>, why: RegExp) => {
  const r = await result;
  assert.equal(r.ok, false, "it should have been refused");
  if (!r.ok) assert.match(r.error, why);
};
/** Refused by the database itself, whatever the app's code does. */
const locked = (statement: PromiseLike<unknown>) =>
  assert.rejects(
    async () => void (await statement),
    (error: { cause?: { code?: string } }) => error.cause?.code === "KGL01",
  );

const recordOf = async (person: Person) => (await db.select().from(cashDeclarations).where(eq(cashDeclarations.userId, person.id)))[0]!;
const resultOf = async (person: Person) => (await db.select().from(cashReconciliations).where(eq(cashReconciliations.userId, person.id)))[0]!;
const pendingRequest = async (declarationId: string) =>
  (
    await db
      .select()
      .from(cashRequests)
      .where(and(eq(cashRequests.declarationId, declarationId), eq(cashRequests.status, "PENDING")))
  )[0]!;
const auditOf = async (entityId: string) => (await db.select().from(auditLogs).where(eq(auditLogs.entityId, entityId))).map((a) => a.action);

const vista = (person: Person, cash: string, card: string, by = officer) =>
  by.does(() => saveVistaFigures({ userId: person.id, businessDate: today, cash, card }));
const askApproval = (enabled: boolean) => ok(officer.does(() => setCashLockApproval({ enabled })));

async function cashier(name: string): Promise<Person> {
  const person = await addPerson(name, "cre");
  await roster(person, today, lobby);
  return person;
}
async function declared(name: string) {
  const person = await cashier(name);
  await ok(person.does(() => submitCash({ businessDate: today, figures: FIGURES })));
  return { person, record: await recordOf(person) };
}
/** Declared, with Vista's figures in: ready to lock. */
async function ready(name: string, vistaCash = "1015", vistaCard = "250") {
  const d = await declared(name);
  await ok(vista(d.person, vistaCash, vistaCard));
  return d;
}

before(async () => {
  lobby = await section("lobby", "Lobby");
  officer = await addPerson("Duty Officer", "duty_officer");
  other = await addPerson("Second Officer", "duty_officer");
});

describe("declaring", () => {
  test("the server adds up the notes, coins and card", async () => {
    const { record } = await declared("Asha");
    assert.equal(record.cashTotalPaise, CASH);
    assert.equal(record.cardTotalPaise, CARD);
    assert.equal(record.status, "SUBMITTED");
    const lines = await db.select().from(cashDeclarationDenominations).where(eq(cashDeclarationDenominations.declarationId, record.id));
    assert.equal(
      lines.reduce((sum, l) => sum + l.denominationPaise * l.count, 0),
      CASH,
    );
    assert.deepEqual(await auditOf(record.id), ["CASH_SUBMITTED"]);
  });

  test("two taps on two phones make one record", async () => {
    const person = await cashier("Bala");
    const results = await Promise.all([1, 2, 3].map(() => person.does(() => submitCash({ businessDate: today, figures: FIGURES }))));
    assert.equal(results.filter((r) => r.ok).length, 1);
    const rows = await db.select().from(cashDeclarations).where(eq(cashDeclarations.userId, person.id));
    assert.equal(rows.length, 1);
    assert.deepEqual(await auditOf(rows[0]!.id), ["CASH_SUBMITTED"]);
  });

  test("not when signed out, for another day, or without a role that declares", async () => {
    await refused(submitCash({ businessDate: today, figures: FIGURES }), /signed out/);
    const person = await cashier("Chitra");
    await refused(
      person.does(() => submitCash({ businessDate: addDays(today, -1), figures: FIGURES })),
      /business date has changed/,
    );
    const store = await addPerson("Store", "store");
    await refused(
      store.does(() => submitCash({ businessDate: today, figures: FIGURES })),
      /role does not declare/,
    );
  });
});

describe("locking without the staff member's OK", () => {
  before(() => askApproval(false));

  test("keeps the shortage and the excess apart", async () => {
    const { person, record } = await ready("Deepa", "1115", "200");
    await ok(officer.does(() => requestCashLock({ declarationId: record.id, version: record.version, approval: false })));
    assert.equal((await recordOf(person)).status, "LOCKED");
    const r = await resultOf(person);
    assert.deepEqual([r.cashDiffPaise, r.cardDiffPaise, r.overallDiffPaise, r.lockedBy], [-100_00, 50_00, -50_00, officer.id]);
  });

  test("two officers at once: one locks it, the other is told", async () => {
    const { record } = await ready("Elango");
    const lock = (by: Person) => by.does(() => requestCashLock({ declarationId: record.id, version: record.version, approval: false }));
    const results = await Promise.all([lock(officer), lock(other)]);
    assert.equal(results.filter((r) => r.ok).length, 1);
    assert.equal((await auditOf(record.id)).filter((a) => a === "CASH_LOCKED_BY_ADMIN").length, 1);
  });

  test("the record changes just as it is being locked: the officer has to look again", async () => {
    const { person, record } = await ready("Eswari");
    const result = meanwhile(
      (tx) =>
        tx
          .update(cashDeclarations)
          .set({ cardTotalPaise: 1_00, version: record.version + 1 })
          .where(eq(cashDeclarations.id, record.id)),
      () => officer.does(() => requestCashLock({ declarationId: record.id, version: record.version, approval: false })),
    );
    await refused(result, /changed since you opened/);
    assert.equal((await recordOf(person)).status, "SUBMITTED");
  });

  test("not while Vista's figures are missing, or changed since the officer looked", async () => {
    const { person, record } = await declared("Farook");
    const lock = (vistaCash?: number) => officer.does(() => requestCashLock({ declarationId: record.id, version: record.version, vistaCash, approval: false }));
    await refused(lock(), /enter the Vista cash and card/);
    await ok(vista(person, "1000", "250"));
    await refused(lock(CASH), /changed since you opened/);
    assert.equal((await recordOf(person)).status, "SUBMITTED");
  });

  test("lock all: one that can't be locked stops them all", async () => {
    const a = await ready("Gopal");
    const b = await declared("Hema");
    const items = [a, b].map(({ record }) => ({ declarationId: record.id, version: record.version }));
    await refused(
      officer.does(() => requestCashLockAll({ items, approval: false })),
      /Hema: enter the Vista/,
    );
    assert.equal((await recordOf(a.person)).status, "SUBMITTED");
    assert.equal((await resultOf(a.person)).lockedAt, null);
  });

  test("nobody handles their own cash, and staff can't lock", async () => {
    const { person, record } = await ready("Indu");
    await refused(
      person.does(() => requestCashLock({ declarationId: record.id, version: record.version, approval: false })),
      /role does not allow/,
    );
    await refused(vista(officer, "10", "10"), /your own cash/);
  });
});

describe("the database keeps a locked record as it is", () => {
  test("its figures, lines, result and the record itself", async () => {
    await askApproval(false);
    const { person, record } = await ready("Jaya");
    await ok(officer.does(() => requestCashLock({ declarationId: record.id, version: record.version, approval: false })));
    await locked(db.update(cashDeclarations).set({ cashTotalPaise: 1 }).where(eq(cashDeclarations.id, record.id)));
    await locked(db.update(cashDeclarations).set({ status: "SUBMITTED" }).where(eq(cashDeclarations.id, record.id)));
    await locked(db.delete(cashDeclarations).where(eq(cashDeclarations.id, record.id)));
    await locked(db.update(cashDeclarationDenominations).set({ count: 9 }).where(eq(cashDeclarationDenominations.declarationId, record.id)));
    await locked(db.delete(cashDeclarationDenominations).where(eq(cashDeclarationDenominations.declarationId, record.id)));
    await locked(db.update(cashReconciliations).set({ expectedCashPaise: 1 }).where(eq(cashReconciliations.userId, person.id)));
    await refused(vista(person, "1", "1"), /locked/);
    assert.equal((await recordOf(person)).cashTotalPaise, CASH);
  });

  test("a record can't be locked past the lock request", async () => {
    const { record } = await ready("Kavin");
    await locked(db.update(cashDeclarations).set({ status: "LOCKED" }).where(eq(cashDeclarations.id, record.id)));
  });
});

describe("locking with the staff member's OK", () => {
  before(() => askApproval(true));

  test("their OK locks exactly what they were shown", async () => {
    const { person, record } = await ready("Latha");
    await ok(officer.does(() => requestCashLock({ declarationId: record.id, version: record.version, approval: true })));
    assert.equal((await recordOf(person)).status, "LOCK_PENDING");
    await refused(vista(person, "1", "1"), /request is pending/);
    const { id: requestId } = await pendingRequest(record.id);
    await refused(
      other.does(() => confirmCashLock({ requestId })),
      /not yours/,
    );
    await ok(person.does(() => confirmCashLock({ requestId })));
    assert.equal((await recordOf(person)).status, "LOCKED");
    assert.equal((await resultOf(person)).overallDiffPaise, 0);
  });

  test("withdrawn while they press OK: one of the two happens, never both", async () => {
    const { person, record } = await ready("Mani");
    await ok(officer.does(() => requestCashLock({ declarationId: record.id, version: record.version, approval: true })));
    const { id: requestId } = await pendingRequest(record.id);
    const [confirmed, withdrawn] = await Promise.all([person.does(() => confirmCashLock({ requestId })), officer.does(() => cancelCashRequest({ requestId }))]);
    assert.notEqual(confirmed.ok, withdrawn.ok);
    assert.equal((await recordOf(person)).status, confirmed.ok ? "LOCKED" : "SUBMITTED");
  });

  test("a correction counts only once they approve it", async () => {
    const { person, record } = await ready("Nila");
    const corrected = { notes: { "50000": "1", "10000": "4" }, coins: "15", card: "300" };
    await ok(officer.does(() => requestCashEdit({ declarationId: record.id, version: record.version, figures: corrected })));
    assert.equal((await recordOf(person)).cashTotalPaise, CASH);
    await ok(person.does(async () => approveCashEdit({ requestId: (await pendingRequest(record.id)).id })));
    const after = await recordOf(person);
    assert.deepEqual([after.status, after.cashTotalPaise, after.cardTotalPaise], ["SUBMITTED", 915_00, 300_00]);
    // The officer's page still shows the record as it was before the correction.
    await refused(
      officer.does(() => requestCashLock({ declarationId: record.id, version: record.version, approval: true })),
      /changed since you opened/,
    );
  });

  test("the lock setting changed since the page was opened", async () => {
    const { record } = await ready("Omana");
    await refused(
      officer.does(() => requestCashLock({ declarationId: record.id, version: record.version, approval: false })),
      /setting was just changed/,
    );
  });
});
