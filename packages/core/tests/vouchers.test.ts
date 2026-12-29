import { test } from "node:test";
import assert from "node:assert/strict";
import { liveTotals, parseDeclaration } from "../src/cash";
import { captureSize, countedVoucherTotal, isJpeg, MAX_VOUCHERS, photoRefusal } from "../src/vouchers";

const P1 = "11111111-1111-4111-8111-111111111111";
const P2 = "22222222-2222-4222-8222-222222222222";

test("vouchers are part of the cash total, each with an amount and a photo", () => {
  const r = parseDeclaration({
    notes: { "50000": "2" },
    coins: "",
    card: "",
    change: "100",
    vouchers: [
      { amount: "250", photoId: P1 },
      { amount: "100+50", photoId: P2.toUpperCase() },
    ],
  });
  assert.ok(r.ok);
  if (!r.ok) return;
  assert.equal(r.figures.voucher, 25000 + 15000);
  assert.equal(r.figures.cash, 100000 + 10000 + 40000);
  assert.deepEqual(r.figures.vouchers, [
    { amount: 25000, photoId: P1, description: null },
    { amount: 15000, photoId: P2, description: null },
  ]);
});

test("a voucher needs an amount above zero and its own photo", () => {
  const r = parseDeclaration({
    notes: {},
    coins: "",
    card: "",
    vouchers: [
      { amount: "", photoId: P1 },
      { amount: "10", photoId: "" },
      { amount: "12.345", photoId: "not-an-id" },
      { amount: "5", photoId: P1 },
    ],
  });
  assert.ok(!r.ok);
  if (r.ok) return;
  assert.ok(r.errors["voucher:0"]);
  assert.ok(r.errors["voucherPhoto:1"]);
  assert.ok(r.errors["voucher:2"] && r.errors["voucherPhoto:2"]);
  assert.ok(r.errors["voucherPhoto:3"]); // the same photo twice
  assert.equal(r.errors["voucher:1"], undefined);
});

test("too many vouchers, or not a list, is refused", () => {
  const many = Array.from({ length: MAX_VOUCHERS + 1 }, () => ({ amount: "1", photoId: P1 }));
  assert.ok(!parseDeclaration({ notes: {}, coins: "", card: "", vouchers: many }).ok);
  assert.ok(!parseDeclaration({ notes: {}, coins: "", card: "", vouchers: "x" }).ok);
  const none = parseDeclaration({ notes: {}, coins: "", card: "" });
  assert.ok(none.ok && none.figures.voucher === 0 && none.figures.vouchers.length === 0);
});

test("live totals add the vouchers typed so far", () => {
  const t = liveTotals({
    notes: { "10000": "1" },
    coins: "",
    card: "",
    vouchers: [
      { amount: "50", photoId: "" },
      { amount: "x", photoId: "" },
    ],
  });
  assert.equal(t.voucher, 5000);
  assert.equal(t.cash, 15000);
});

test("only a rejected voucher stops counting", () => {
  assert.equal(
    countedVoucherTotal([
      { amount: 100, status: "PENDING" },
      { amount: 200, status: "VERIFIED" },
      { amount: 400, status: "REJECTED" },
    ]),
    300,
  );
});

test("photos: JPEG only, within size", () => {
  const jpeg = new Uint8Array(5000);
  jpeg.set([0xff, 0xd8, 0xff, 0xe0]);
  jpeg.set([0xff, 0xd9], jpeg.length - 2);
  assert.ok(isJpeg(jpeg));
  assert.equal(photoRefusal(jpeg), null);
  const png = new Uint8Array(5000);
  png.set([0x89, 0x50, 0x4e, 0x47]);
  assert.ok(photoRefusal(png));
  assert.ok(photoRefusal(new Uint8Array(10)));
  assert.ok(photoRefusal(new Uint8Array(2_000_000)));
});

test("captures shrink to the longest side, never grow", () => {
  assert.deepEqual(captureSize(3200, 2400), { width: 1600, height: 1200 });
  assert.deepEqual(captureSize(800, 600), { width: 800, height: 600 });
  assert.deepEqual(captureSize(0, 600), { width: 0, height: 0 });
});

test("with voucher photos off, a voucher needs a description and no photo", () => {
  const r = parseDeclaration(
    {
      notes: {},
      coins: "100",
      card: "",
      vouchers: [
        { amount: "250", photoId: "", description: "  Staff   meal " },
        { amount: "50", photoId: P1, description: "Complimentary popcorn" },
      ],
    },
    { voucherPhoto: false },
  );
  assert.ok(r.ok);
  if (!r.ok) return;
  assert.deepEqual(
    r.figures.vouchers,
    [
      { amount: 25000, photoId: null, description: "Staff meal" },
      { amount: 5000, photoId: null, description: "Complimentary popcorn" },
    ],
    "spaces tidied; a photo sent anyway is not kept",
  );
  assert.equal(r.figures.cash, 10000 + 30000);
});

test("with voucher photos off, a missing or too long description is refused; no photo is asked for", () => {
  const r = parseDeclaration(
    {
      notes: {},
      coins: "",
      card: "",
      vouchers: [
        { amount: "10", photoId: "", description: "   " },
        { amount: "10", photoId: "", description: "x".repeat(121) },
      ],
    },
    { voucherPhoto: false },
  );
  assert.ok(!r.ok);
  if (r.ok) return;
  assert.ok(r.errors["voucherNote:0"]);
  assert.ok(r.errors["voucherNote:1"]);
  assert.equal(r.errors["voucherPhoto:0"], undefined);
});

test("with voucher photos on, a description is optional and kept", () => {
  const r = parseDeclaration({ notes: {}, coins: "", card: "", vouchers: [{ amount: "10", photoId: P1, description: "Snacks" }] });
  assert.ok(r.ok && r.figures.vouchers[0].description === "Snacks" && r.figures.vouchers[0].photoId === P1);
});
