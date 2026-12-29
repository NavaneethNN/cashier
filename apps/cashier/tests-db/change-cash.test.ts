import assert from "node:assert/strict";
import { before, describe, test } from "node:test";
import { eq } from "drizzle-orm";
import { getBusinessDate } from "@kg/core/dates";
import { db } from "@kg/db";
import { auditLogs, cashDeclarationDenominations, cashDeclarations, cashHandovers } from "@kg/db/schema";
import { addPerson, type Person, roster, section } from "@kg/testing/people";
import { ok, refused } from "@kg/testing/results";
import { requestCashLock, saveVistaFigures, setCashLockApproval, submitCash } from "@/actions/cash";
import {
  dismissChangeCashNotice,
  putBackChangeCash,
  resendChangeCash,
  respondChangeCash,
  returnChangeCash,
  reviewChangeCash,
  setChangeCash,
} from "@/actions/change-cash";

/* Change cash from the Morning person who gives it to the officer who closes it: no rupee lost or counted twice. */

const today = getBusinessDate();
/** 2 x 500 + 15 in coins = ₹1,015 counted, ₹250 card. */
const FIGURES = { notes: { "50000": "2" }, coins: "15", card: "250" };
const COUNTED = 1015_00;
const CHANGE = 200_00;

let lobby: string;
let kitchen: string;
let officer: Person;
let other: Person;

const submit = (person: Person, more: { change?: string; changeTo?: string } = {}) =>
  person.does(() => submitCash({ businessDate: today, figures: { ...FIGURES, ...more } }));
const recordsOf = (person: Person) => db.select().from(cashDeclarations).where(eq(cashDeclarations.userId, person.id));
const recordOf = async (person: Person) => (await recordsOf(person))[0]!;
const handoversOf = (person: Person) => db.select().from(cashHandovers).where(eq(cashHandovers.fromUserId, person.id)).orderBy(cashHandovers.createdAt);
const statusesOf = async (person: Person) => (await handoversOf(person)).map((h) => h.status);
const auditOf = async (entityId: string) =>
  (await db.select().from(auditLogs).where(eq(auditLogs.entityId, entityId)).orderBy(auditLogs.createdAt)).map((a) => a.action);
const countedOf = async (declarationId: string) =>
  (await db.select().from(cashDeclarationDenominations).where(eq(cashDeclarationDenominations.declarationId, declarationId))).reduce(
    (sum, l) => sum + l.denominationPaise * l.count,
    0,
  );

const turn = (enabled: boolean) => ok(officer.does(() => setChangeCash({ enabled })));
const respond = (by: Person, id: string, accept: boolean) => by.does(() => respondChangeCash({ id, accept }));
const giveBack = (by: Person, id: string, returned = "200") => by.does(() => returnChangeCash({ id, returned }));
const review = (by: Person, id: string, accept: boolean, note?: string) => by.does(() => reviewChangeCash({ id, accept, note }));
const resend = (by: Person, id: string, to: Person) => by.does(() => resendChangeCash({ id, toUserId: to.id }));
const putBack = (by: Person, record: { id: string; version: number }, notes: Record<string, string> = { "10000": "2" }) =>
  by.does(() => putBackChangeCash({ declarationId: record.id, version: record.version, notes, coins: "" }));
async function lock(person: Person) {
  const { id, version, cashTotalPaise } = await recordOf(person);
  await ok(officer.does(() => saveVistaFigures({ userId: person.id, businessDate: today, cash: String(cashTotalPaise / 100), card: "250" })));
  return officer.does(() => requestCashLock({ declarationId: id, version, approval: false }));
}

async function cashier(name: string, worksAs: "MORNING" | "EVENING" = "MORNING", sectionId = lobby): Promise<Person> {
  const person = await addPerson(name, "cre");
  await roster(person, today, sectionId, worksAs);
  return person;
}
/** A Morning person closed their cash and sent ₹200 change to an Evening person. */
async function sent(name: string) {
  const giver = await cashier(`${name} (morning)`);
  const taker = await cashier(`${name} (evening)`, "EVENING");
  await ok(submit(giver, { change: "200", changeTo: taker.id }));
  const [handover] = await handoversOf(giver);
  return { giver, taker, id: handover!.id, record: await recordOf(giver) };
}
async function rejected(name: string) {
  const s = await sent(name);
  await ok(respond(s.taker, s.id, false));
  return s;
}
/** Accepted, and returned after the Evening person closed their own cash. */
async function returned(name: string) {
  const s = await sent(name);
  await ok(respond(s.taker, s.id, true));
  await ok(submit(s.taker));
  await ok(giveBack(s.taker, s.id));
  return s;
}

before(async () => {
  lobby = await section("lobby", "Lobby");
  kitchen = await section("kitchen", "Kitchen", { declaresCash: false });
  officer = await addPerson("Duty Officer", "duty_officer");
  other = await addPerson("Second Officer", "duty_officer");
  await ok(officer.does(() => setCashLockApproval({ enabled: false })));
});

describe("handing it over", () => {
  test("only once it is turned on in Settings", async () => {
    const giver = await cashier("Asha");
    const taker = await cashier("Bala", "EVENING");
    await refused(submit(giver, { change: "200", changeTo: taker.id }), /turned off/);
    assert.deepEqual(await recordsOf(giver), []);
    await refused(
      giver.does(() => setChangeCash({ enabled: true })),
      /Changing cash settings/,
    );
    await turn(true);
    await ok(submit(giver, { change: "200", changeTo: taker.id }));
  });

  test("it is part of the giver's cash", async () => {
    const { record, giver } = await sent("Chitra");
    assert.deepEqual([record.cashTotalPaise, record.changeOutPaise], [COUNTED + CHANGE, CHANGE]);
    assert.equal(await countedOf(record.id), COUNTED);
    const [h] = await handoversOf(giver);
    assert.deepEqual([h!.status, h!.amountPaise, h!.declarationId], ["PENDING", CHANGE, record.id]);
    assert.deepEqual((await auditOf(record.id)).sort(), ["CASH_SUBMITTED", "CHANGE_CASH_SENT"]);
  });

  test("only by Morning and Mid staff, to someone else who declares cash that day", async () => {
    const giver = await cashier("Deepa");
    const taker = await cashier("Elango", "EVENING");
    const cook = await cashier("Farook", "EVENING", kitchen);
    await refused(submit(taker, { change: "200", changeTo: giver.id }), /Only Morning and Mid/);
    await refused(submit(officer, { change: "200", changeTo: taker.id }), /Only people on the Duty Roster/);
    await refused(submit(giver, { change: "200" }), /Choose who/);
    for (const wrong of [giver, cook, officer]) await refused(submit(giver, { change: "200", changeTo: wrong.id }), /can't take change cash/);
    // Nothing is left half saved by a refusal.
    for (const person of [giver, taker, officer]) assert.deepEqual(await recordsOf(person), []);
  });
});

describe("from the Evening person to the officer", () => {
  test("accepted, returned, sent back, returned again and closed", async () => {
    const { giver, taker, id, record } = await sent("Gopal");
    await ok(respond(taker, id, true));
    await refused(giveBack(taker, id), /Close your own cash first/);
    await ok(submit(taker));
    // What they hold for someone else is not their own cash.
    assert.equal((await recordOf(taker)).cashTotalPaise, COUNTED);
    await refused(giveBack(taker, id, "199.50"), /Return exactly that amount/);
    await refused(review(officer, id, true), /updated meanwhile/);
    await ok(giveBack(taker, id));

    await refused(review(officer, id, false), /Write what needs fixing/);
    await ok(review(officer, id, false, "₹20 short in the bag"));
    let [h] = await handoversOf(giver);
    assert.deepEqual([h!.status, h!.adminNote, h!.returnedPaise], ["ACCEPTED", "₹20 short in the bag", null]);
    await ok(giveBack(taker, id));
    await ok(review(officer, id, true));
    [h] = await handoversOf(giver);
    assert.deepEqual([h!.status, h!.returnedPaise, h!.confirmedBy, h!.adminNote], ["CONFIRMED", CHANGE, officer.id, null]);

    await ok(giver.does(() => dismissChangeCashNotice({ id })));
    assert.ok((await handoversOf(giver))[0]!.giverSeenAt);
    assert.deepEqual((await auditOf(record.id)).slice(2), [
      "CHANGE_CASH_ACCEPTED",
      "CHANGE_CASH_RETURNED",
      "CHANGE_CASH_SENT_BACK",
      "CHANGE_CASH_RETURNED",
      "CHANGE_CASH_CONFIRMED",
    ]);
  });

  test("each step only by the person it belongs to", async () => {
    const { giver, taker, id } = await sent("Hema");
    await refused(respond(giver, id, true), /not sent to you/);
    await ok(respond(taker, id, true));
    await refused(giveBack(giver, id), /not given to you/);
    await ok(submit(taker));
    await ok(giveBack(taker, id));
    await refused(review(taker, id, true), /role does not allow/);
    await refused(review(giver, id, true), /role does not allow/);
    await refused(
      taker.does(() => dismissChangeCashNotice({ id })),
      /not yours/,
    );
    // Someone who took it and has since become an officer.
    await db.update(cashHandovers).set({ toUserId: officer.id }).where(eq(cashHandovers.id, id));
    await refused(review(officer, id, true), /your own change cash/);
    await ok(review(other, id, true));
  });

  test("accepted and rejected at the same moment: only one of the two happens", async () => {
    const { giver, taker, id, record } = await sent("Indu");
    const [yes, no] = await Promise.all([respond(taker, id, true), respond(taker, id, false)]);
    assert.notEqual(yes.ok, no.ok);
    assert.deepEqual(await statusesOf(giver), [yes.ok ? "ACCEPTED" : "REJECTED"]);
    assert.equal((await auditOf(record.id)).length, 3);
  });

  test("returned with two taps, closed by two officers: each counts once", async () => {
    const { giver, taker, id, record } = await sent("Jaya");
    await ok(respond(taker, id, true));
    await ok(submit(taker));
    const taps = await Promise.all([giveBack(taker, id), giveBack(taker, id)]);
    assert.equal(taps.filter((r) => r.ok).length, 1);
    const closed = await Promise.all([review(officer, id, true), review(other, id, true)]);
    assert.equal(closed.filter((r) => r.ok).length, 1);
    assert.deepEqual(await statusesOf(giver), ["CONFIRMED"]);
    assert.deepEqual((await auditOf(record.id)).slice(3), ["CHANGE_CASH_RETURNED", "CHANGE_CASH_CONFIRMED"]);
  });

  test("closed and sent back at the same moment: only one of the two happens", async () => {
    const { giver, id } = await returned("Kavin");
    const [yes, no] = await Promise.all([review(officer, id, true), review(other, id, false, "Count again")]);
    assert.notEqual(yes.ok, no.ok);
    assert.deepEqual(await statusesOf(giver), [yes.ok ? "CONFIRMED" : "ACCEPTED"]);
  });
});

describe("after a rejection", () => {
  test("given to someone else: one of two taps counts, and the giver's cash stays the same", async () => {
    const { giver, taker, id, record } = await rejected("Latha");
    const next = await cashier("Mani", "EVENING");
    await refused(resend(taker, id, next), /not yours/);
    await refused(resend(giver, id, giver), /can't take change cash/);
    const taps = await Promise.all([resend(giver, id, next), resend(giver, id, next)]);
    assert.equal(taps.filter((r) => r.ok).length, 1);
    assert.deepEqual(await statusesOf(giver), ["REJECTED", "PENDING"]);
    assert.deepEqual(await recordOf(giver), record);
    const second = (await handoversOf(giver))[1]!;
    assert.deepEqual([second.toUserId, second.amountPaise], [next.id, CHANGE]);
    // The database allows one under way per person and day, whatever the app's code does.
    await assert.rejects(
      async () => void (await db.insert(cashHandovers).values({ ...second, id: undefined, toUserId: taker.id })),
      (error: { cause?: { code?: string } }) => error.cause?.code === "23505",
    );
  });

  test("put back in the giver's own cash: counted by note, the total stays the same", async () => {
    const { giver, taker, record } = await rejected("Nila");
    await refused(putBack(giver, record, { "10000": "1" }), /must add up to the change cash/);
    await refused(putBack(taker, record), /not yours/);
    await ok(putBack(giver, record));
    const after = await recordOf(giver);
    assert.deepEqual([after.cashTotalPaise, after.changeOutPaise, after.version], [COUNTED + CHANGE, 0, record.version + 1]);
    assert.equal(await countedOf(record.id), COUNTED + CHANGE);
    await refused(putBack(giver, after), /updated meanwhile/);
    assert.equal(await countedOf(record.id), COUNTED + CHANGE);
  });

  test("put back and given to someone else at the same moment: only one of the two happens", async () => {
    const { giver, id, record } = await rejected("Omana");
    const next = await cashier("Prabhu", "EVENING");
    const [back, again] = await Promise.all([putBack(giver, record), resend(giver, id, next)]);
    assert.notEqual(back.ok, again.ok);
    assert.deepEqual(await statusesOf(giver), back.ok ? ["REJECTED"] : ["REJECTED", "PENDING"]);
    const after = await recordOf(giver);
    assert.equal(after.cashTotalPaise, COUNTED + CHANGE);
    assert.equal(after.changeOutPaise, back.ok ? 0 : CHANGE);
    assert.equal((await countedOf(record.id)) + after.changeOutPaise, after.cashTotalPaise);
  });

  test("not put back while the other person has it, or may still accept it", async () => {
    const { giver, taker, id, record } = await sent("Radha");
    await refused(putBack(giver, record), /updated meanwhile/);
    await ok(respond(taker, id, true));
    await refused(putBack(giver, record), /updated meanwhile/);
    assert.equal(await countedOf(record.id), COUNTED);
  });
});

describe("locking the giver's cash", () => {
  test("waits for the answer; the rest goes on after it is locked", async () => {
    const { giver, taker, id } = await sent("Selvi");
    await refused(lock(giver), /has not been accepted yet/);
    await ok(respond(taker, id, true));
    await ok(lock(giver));
    const locked = await recordOf(giver);
    assert.deepEqual([locked.status, locked.cashTotalPaise], ["LOCKED", COUNTED + CHANGE]);
    await ok(submit(taker));
    await ok(giveBack(taker, id));
    await ok(review(officer, id, true));
    assert.deepEqual(await recordOf(giver), locked);
  });

  test("rejected, then locked: it can go to someone else, but not back into the locked cash", async () => {
    const { giver, id } = await rejected("Tamil");
    await ok(lock(giver));
    const locked = await recordOf(giver);
    await refused(putBack(giver, locked), /Your cash is locked/);
    await ok(resend(giver, id, await cashier("Uma", "EVENING")));
    assert.deepEqual(await recordOf(giver), locked);
  });
});

describe("turned off while some is under way", () => {
  test("it can still be answered, returned, closed or put back, but not given to someone else", async () => {
    const a = await sent("Vani");
    const b = await rejected("Wasim");
    const next = await cashier("Yamuna", "EVENING");
    await turn(false);
    await refused(resend(b.giver, b.id, next), /turned off/);
    await ok(putBack(b.giver, b.record));
    await ok(respond(a.taker, a.id, true));
    await ok(submit(a.taker));
    await ok(giveBack(a.taker, a.id));
    await ok(review(officer, a.id, true));
  });
});
