import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { before, describe, test } from "node:test";
import { and, eq } from "drizzle-orm";
import { addDays, getBusinessDate } from "@kg/core/dates";
import { db } from "@kg/db";
import { auditLogs, cashDeclarations, cashReconciliations, cashRequests, cashVoucherPhotos, cashVouchers } from "@kg/db/schema";
import { addPerson, type Person, roster, section } from "@kg/testing/people";
import { ok, refused } from "@kg/testing/results";
import { approveCashEdit, requestCashEdit, requestCashLock, saveVistaFigures, setCashLockApproval, submitCash } from "@/actions/cash";
import { resendVoucher, reviewVoucher, setVoucherPhoto } from "@/actions/vouchers";
import { GET as photoRoute } from "@/app/api/cash/voucher-photos/[id]/route";
import { POST as uploadRoute } from "@/app/api/cash/voucher-photos/route";

/* Vouchers taken instead of cash: they count until an officer rejects them, and a record waits until each is checked. */

const today = getBusinessDate();
/** 2 x 500 + 15 in coins = ₹1,015 counted, ₹250 card. */
const FIGURES = { notes: { "50000": "2" }, coins: "15", card: "250" };
const COUNTED = 1015_00;

type Typed = { amount: string; photoId?: string; description?: string };

let lobby: string;
let officer: Person;
let other: Person;

const submit = (person: Person, vouchers: Typed[]) =>
  person.does(() => submitCash({ businessDate: today, figures: { ...FIGURES, vouchers: vouchers.map((v) => ({ photoId: "", ...v })) } }));
const recordsOf = (person: Person) => db.select().from(cashDeclarations).where(eq(cashDeclarations.userId, person.id));
const recordOf = async (person: Person) => (await recordsOf(person))[0]!;
const vouchersOf = (person: Person) => db.select().from(cashVouchers).where(eq(cashVouchers.userId, person.id)).orderBy(cashVouchers.amountPaise);
const auditOf = async (entityId: string) =>
  (await db.select().from(auditLogs).where(eq(auditLogs.entityId, entityId)).orderBy(auditLogs.createdAt)).map((a) => a.action);
/** Their cash is always what they counted and the vouchers not rejected. */
async function addsUp(person: Person, vouchers: number) {
  const record = await recordOf(person);
  assert.deepEqual([record.cashTotalPaise, record.voucherPaise], [COUNTED + vouchers, vouchers]);
}

const verify = (by: Person, id: string, version: number) => by.does(() => reviewVoucher({ id, verify: true, version }));
const reject = (by: Person, id: string, version: number, note = "Not signed") => by.does(() => reviewVoucher({ id, verify: false, note, version }));
const resend = (by: Person, id: string, more: { description?: string; photoId?: string } = { description: "Staff meal, signed" }) =>
  by.does(() => resendVoucher({ id, ...more }));
async function lock(person: Person) {
  const { id, version } = await recordOf(person);
  await ok(officer.does(() => saveVistaFigures({ userId: person.id, businessDate: today, cash: "1015", card: "250" })));
  return officer.does(() => requestCashLock({ declarationId: id, version, approval: false }));
}

async function cashier(name: string): Promise<Person> {
  const person = await addPerson(name, "cre");
  await roster(person, today, lobby);
  return person;
}
/** Cash submitted with one ₹300 voucher. */
async function withVoucher(name: string) {
  const person = await cashier(name);
  await ok(submit(person, [{ amount: "300", description: "Staff meal" }]));
  const [voucher] = await vouchersOf(person);
  return { person, id: voucher!.id, record: await recordOf(person) };
}

before(async () => {
  lobby = await section("lobby", "Lobby");
  officer = await addPerson("Duty Officer", "duty_officer");
  other = await addPerson("Second Officer", "duty_officer");
  await ok(officer.does(() => setCashLockApproval({ enabled: false })));
});

describe("adding them", () => {
  test("each counts in the cash total and waits to be checked", async () => {
    const person = await cashier("Asha");
    await ok(
      submit(person, [
        { amount: "100.50", description: "  Staff   meal " },
        { amount: "200", description: "Taxi" },
      ]),
    );
    await addsUp(person, 300_50);
    assert.deepEqual(
      (await vouchersOf(person)).map((v) => [v.amountPaise, v.description, v.status]),
      [
        [100_50, "Staff meal", "PENDING"],
        [200_00, "Taxi", "PENDING"],
      ],
    );
  });

  test("not without an amount or what it is for, nor more than ten", async () => {
    const person = await cashier("Bala");
    for (const bad of [{ amount: "0", description: "Taxi" }, { amount: "-5", description: "Taxi" }, { amount: "50" }, { amount: "50", description: " " }])
      await refused(submit(person, [{ amount: "100", description: "Meal" }, bad]), /correct the highlighted/);
    await refused(submit(person, Array(11).fill({ amount: "10", description: "Meal" })), /at most 10/);
    assert.deepEqual(await recordsOf(person), []);
  });
});

describe("checking them", () => {
  test("a record can't be locked until its voucher is checked; verified, it counts as cash", async () => {
    const { person, id, record } = await withVoucher("Chitra");
    await refused(lock(person), /voucher has not been checked yet/);
    await ok(verify(officer, id, record.version));
    await addsUp(person, 300_00);
    const [v] = await vouchersOf(person);
    assert.deepEqual([v!.status, v!.verifiedBy], ["VERIFIED", officer.id]);
    await refused(reject(officer, id, record.version), /updated meanwhile/);
    await ok(lock(person));
    const [result] = await db.select().from(cashReconciliations).where(eq(cashReconciliations.userId, person.id));
    assert.equal(result!.cashDiffPaise, 300_00);
  });

  test("rejected, it is taken off the cash", async () => {
    const { person, id, record } = await withVoucher("Deepa");
    await refused(reject(officer, id, record.version, "  "), /Say why/);
    await ok(reject(officer, id, record.version));
    await addsUp(person, 0);
    const [v] = await vouchersOf(person);
    assert.deepEqual([v!.status, v!.note], ["REJECTED", "Not signed"]);
    await refused(reject(officer, id, record.version + 1), /updated meanwhile/);
    await addsUp(person, 0);
    await ok(lock(person));
    await refused(resend(person, id), /Your cash is locked/);
    assert.deepEqual((await auditOf(record.id)).slice(0, 2), ["CASH_SUBMITTED", "VOUCHER_REJECTED"]);
  });

  test("only by someone with Cash & Card, and never one's own", async () => {
    const { person, id, record } = await withVoucher("Elango");
    await refused(verify(person, id, record.version), /role does not allow/);
    await ok(submit(officer, [{ amount: "40", description: "Tea" }]));
    const [own] = await vouchersOf(officer);
    await refused(verify(officer, own!.id, 1), /your own voucher/);
    await refused(reject(officer, own!.id, 1), /your own voucher/);
    await ok(verify(other, own!.id, 1));
  });

  test("two officers at the same moment: one decides, and the cash follows", async () => {
    const { person, id, record } = await withVoucher("Farook");
    const [yes, no] = await Promise.all([verify(officer, id, record.version), reject(other, id, record.version)]);
    assert.notEqual(yes.ok, no.ok);
    assert.equal((await vouchersOf(person))[0]!.status, yes.ok ? "VERIFIED" : "REJECTED");
    await addsUp(person, yes.ok ? 300_00 : 0);
  });

  test("two vouchers of one person rejected from the same page: the second has to look again", async () => {
    const person = await cashier("Gopal");
    await ok(
      submit(person, [
        { amount: "100", description: "Meal" },
        { amount: "200", description: "Taxi" },
      ]),
    );
    const [a, b] = await vouchersOf(person);
    const { version } = await recordOf(person);
    const results = await Promise.all([reject(officer, a!.id, version), reject(other, b!.id, version)]);
    assert.equal(results.filter((r) => r.ok).length, 1);
    await addsUp(person, results[0]!.ok ? 200_00 : 100_00);
    const left = results[0]!.ok ? b! : a!;
    await ok(reject(officer, left.id, (await recordOf(person)).version));
    await addsUp(person, 0);
  });

  test("not rejected while a correction waits for the staff member; the correction leaves vouchers alone", async () => {
    const { person, id, record } = await withVoucher("Hema");
    const corrected = { notes: { "50000": "2", "10000": "1" }, coins: "15", card: "250" };
    await ok(officer.does(() => saveVistaFigures({ userId: person.id, businessDate: today, cash: "1015", card: "250" })));
    await ok(officer.does(() => requestCashEdit({ declarationId: record.id, version: record.version, figures: corrected })));
    await refused(reject(officer, id, (await recordOf(person)).version), /cancel the request/);
    const [request] = await db
      .select()
      .from(cashRequests)
      .where(and(eq(cashRequests.declarationId, record.id), eq(cashRequests.status, "PENDING")));
    await ok(person.does(() => approveCashEdit({ requestId: request!.id })));
    const after = await recordOf(person);
    assert.deepEqual([after.cashTotalPaise, after.voucherPaise], [COUNTED + 100_00 + 300_00, 300_00]);
    assert.equal((await vouchersOf(person))[0]!.status, "PENDING");
  });
});

describe("sending a rejected one again", () => {
  test("it counts again, once, and waits to be checked again", async () => {
    const { person, id, record } = await withVoucher("Indu");
    const someoneElse = await cashier("Jaya");
    await refused(resend(person, id), /updated meanwhile/);
    await ok(reject(officer, id, record.version));
    await refused(resend(someoneElse, id), /not yours/);
    await refused(resend(person, id, { description: "" }), /Say what the voucher is for/);
    const taps = await Promise.all([resend(person, id), resend(person, id)]);
    assert.equal(taps.filter((r) => r.ok).length, 1);
    await addsUp(person, 300_00);
    const [v] = await vouchersOf(person);
    assert.deepEqual([v!.status, v!.description, v!.verifiedBy], ["PENDING", "Staff meal, signed", null]);
    await refused(lock(person), /voucher has not been checked yet/);
    await ok(verify(officer, id, (await recordOf(person)).version));
    await ok(lock(person));
    const steps = (await auditOf(record.id)).filter((a) => a.startsWith("VOUCHER_"));
    assert.deepEqual(steps, ["VOUCHER_REJECTED", "VOUCHER_RESENT", "VOUCHER_VERIFIED"]);
  });
});

describe("with a photo of each voucher", () => {
  before(() => ok(officer.does(() => setVoucherPhoto({ enabled: true }))));

  /** Bytes that start and end like a JPEG. */
  const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(3_000, 7), Buffer.from([0xff, 0xd9])]);
  const upload = (person: Person, body: Buffer = JPEG, origin = "https://cashier.test") =>
    person.does(() =>
      uploadRoute(
        new Request("https://cashier.test/api/cash/voucher-photos", {
          method: "POST",
          headers: { "content-type": "image/jpeg", host: "cashier.test", origin },
          body: new Uint8Array(body),
        }) as never,
      ),
    );
  const photo = async (person: Person): Promise<string> => {
    const response = await upload(person);
    assert.equal(response.status, 200);
    return ((await response.json()) as { id: string }).id;
  };
  const see = async (person: Person, id: string) =>
    (await person.does(() => photoRoute(new Request("https://cashier.test") as never, { params: Promise.resolve({ id }) }))).status;

  test("only one's own photo, on one voucher", async () => {
    const person = await cashier("Kavin");
    const mine = await photo(person);
    const theirs = await photo(await cashier("Latha"));
    await refused(submit(person, [{ amount: "300", description: "Meal" }]), /correct the highlighted/);
    for (const wrong of [theirs, randomUUID()]) await refused(submit(person, [{ amount: "300", photoId: wrong }]), /photo could not be found/);
    await refused(
      submit(person, [
        { amount: "300", photoId: mine },
        { amount: "20", photoId: mine.toUpperCase() },
      ]),
      /correct the highlighted/,
    );
    assert.deepEqual(await recordsOf(person), []);
    await ok(submit(person, [{ amount: "300", photoId: mine }]));
    await addsUp(person, 300_00);
  });

  test("uploads take only camera photos, from this site", async () => {
    const person = await cashier("Mani");
    assert.equal((await upload(person, Buffer.alloc(3_000, 1))).status, 400);
    assert.equal((await upload(person, JPEG, "https://elsewhere.test")).status, 403);
  });

  test("seen by its owner and the officers only", async () => {
    const person = await cashier("Nila");
    const id = await photo(person);
    assert.deepEqual([await see(person, id), await see(officer, id), await see(await cashier("Omana"), id)], [200, 200, 404]);
  });

  test("rejected, it needs a new photo; the old one is kept", async () => {
    const person = await cashier("Prabhu");
    const first = await photo(person);
    await ok(submit(person, [{ amount: "300", photoId: first }]));
    const [v] = await vouchersOf(person);
    await ok(reject(officer, v!.id, 1, "Blurred"));
    await refused(resend(person, v!.id), /Take a new photo/);
    await refused(resend(person, v!.id, { photoId: first }), /photo could not be found/);
    const second = await photo(person);
    await ok(resend(person, v!.id, { photoId: second }));
    await addsUp(person, 300_00);
    const [after] = await vouchersOf(person);
    assert.deepEqual([after!.photoId, after!.previousPhotoIds, after!.status], [second, [first], "PENDING"]);
  });

  test("a photo rejected earlier can't be used again, on this voucher or another day's", async () => {
    const person = await cashier("Radha");
    const first = await photo(person);
    await ok(submit(person, [{ amount: "300", photoId: first }]));
    const [v] = await vouchersOf(person);
    await ok(reject(officer, v!.id, 1, "Blurred"));
    await ok(resend(person, v!.id, { photoId: await photo(person) }));
    await ok(reject(officer, v!.id, 3, "Still blurred"));
    await refused(resend(person, v!.id, { photoId: first }), /photo could not be found/);

    // The same person on the next day.
    const yesterday = { businessDate: addDays(today, -1) };
    await db.update(cashDeclarations).set(yesterday).where(eq(cashDeclarations.userId, person.id));
    await db.update(cashVouchers).set(yesterday).where(eq(cashVouchers.userId, person.id));
    await refused(submit(person, [{ amount: "300", photoId: first }]), /photo could not be found/);
    await ok(submit(person, [{ amount: "300", photoId: await photo(person) }]));
  });

  test("uploading tidies away old photos never used, and keeps the rejected ones", async () => {
    const person = await cashier("Selvi");
    const [unused, rejected] = [await photo(person), await photo(person)];
    await ok(submit(person, [{ amount: "300", photoId: rejected }]));
    const [v] = await vouchersOf(person);
    await ok(reject(officer, v!.id, 1, "Blurred"));
    await ok(resend(person, v!.id, { photoId: await photo(person) }));
    await db
      .update(cashVoucherPhotos)
      .set({ createdAt: new Date(Date.now() - 4 * 86_400_000) })
      .where(eq(cashVoucherPhotos.uploadedBy, person.id));
    await photo(person);
    assert.deepEqual([await see(officer, unused), await see(officer, rejected)], [404, 200]);
  });
});
