"use server";

import { eq } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";
import { atomic, db, type Tx, withTransaction } from "@kg/db";
import { appSettings, users } from "@kg/db/schema";
import { type ActionResult, runAction, UserError } from "@kg/core/action";
import { auditStatement, dataAudit } from "@kg/core/audit";
import { assertCashRules, assertPermission, assertSession } from "@/lib/auth/dal";
import { formatRupees } from "@kg/core/cash";
import { getVoucherPhotoSetting, VOUCHER_PHOTO_KEY } from "@/lib/data/cash";
import { dataTables } from "@kg/core/test-mode";
import { uuidSchema } from "@/lib/validation";
import { cleanVoucherDescription, VOUCHER_DESCRIPTION_MAX, VOUCHER_NOTE_MAX } from "@kg/core/vouchers";

function parsed<T>(schema: z.ZodType<T>, input: unknown): T {
  const r = schema.safeParse(input);
  if (!r.success) throw new UserError("Invalid request. Please reload the page.");
  return r.data;
}

const GONE = "This voucher was updated meanwhile. The page has been refreshed: check it and try again.";

/** The voucher and its declaration, both locked for this transaction (declaration first, as elsewhere). */
async function lockVoucher(tx: Tx, id: string) {
  const { cashVouchers, cashDeclarations } = await dataTables();
  const [peek] = await tx.select({ declarationId: cashVouchers.declarationId }).from(cashVouchers).where(eq(cashVouchers.id, id));
  if (!peek) throw new UserError("This voucher no longer exists. Reload the page.");
  const [d] = await tx
    .select({
      id: cashDeclarations.id,
      userId: cashDeclarations.userId,
      businessDate: cashDeclarations.businessDate,
      status: cashDeclarations.status,
      cash: cashDeclarations.cashTotalPaise,
      voucher: cashDeclarations.voucherPaise,
      version: cashDeclarations.version,
    })
    .from(cashDeclarations)
    .where(eq(cashDeclarations.id, peek.declarationId))
    .for("update");
  const [v] = await tx.select().from(cashVouchers).where(eq(cashVouchers.id, id)).for("update");
  if (!d || !v || v.declarationId !== d.id) throw new UserError(GONE);
  const [person] = await tx.select({ fullName: users.fullName }).from(users).where(eq(users.id, d.userId));
  return { d, v, fullName: person?.fullName ?? "" };
}

/* ------------------------------------------------------------------ */
/* Duty officer / admin                                                */
/* ------------------------------------------------------------------ */

const reviewSchema = z.object({
  id: uuidSchema,
  verify: z.boolean(),
  note: z
    .string()
    .max(VOUCHER_NOTE_MAX * 2)
    .optional(),
  /** The declaration's version the page showed. */
  version: z.number().int().positive(),
});

/**
 * Verify: the voucher counts as cash. Reject (with a note): its amount is
 * taken off the staff member's cash total, only while their record is
 * Submitted (no correction or lock waiting). Nobody checks their own voucher.
 */
export async function reviewVoucher(input: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const { cashVouchers, cashDeclarations } = await dataTables();
    const session = await assertPermission("cash");
    const r = parsed(reviewSchema, input);
    const note = (r.note ?? "").replace(/\s+/g, " ").trim();
    if (!r.verify && !note) throw new UserError("Say why the voucher is rejected.", { note: "Add a reason" });
    if (note.length > VOUCHER_NOTE_MAX) throw new UserError(`Keep the note under ${VOUCHER_NOTE_MAX} characters.`, { note: "Too long" });
    const result = await withTransaction(async (tx) => {
      const { d, v, fullName } = await lockVoucher(tx, r.id);
      if (v.userId === session.userId) throw new UserError("You cannot check your own voucher.");
      if (v.status !== "PENDING" || d.version !== r.version) throw new UserError(GONE);
      const now = new Date();
      if (r.verify) {
        if (d.status === "LOCKED") throw new UserError(GONE);
        await tx
          .update(cashVouchers)
          .set({ status: "VERIFIED", note: null, verifiedBy: session.userId, verifiedAt: now, updatedAt: now })
          .where(eq(cashVouchers.id, v.id));
      } else {
        if (d.status !== "SUBMITTED") throw new UserError(`${fullName}: cancel the request waiting on their cash first, then reject the voucher.`);
        await tx
          .update(cashVouchers)
          .set({ status: "REJECTED", note, verifiedBy: session.userId, verifiedAt: now, updatedAt: now })
          .where(eq(cashVouchers.id, v.id));
        await tx
          .update(cashDeclarations)
          .set({
            voucherPaise: d.voucher - v.amountPaise,
            cashTotalPaise: d.cash - v.amountPaise,
            version: d.version + 1,
            updatedAt: now,
          })
          .where(eq(cashDeclarations.id, d.id));
      }
      await dataAudit(
        {
          userId: session.userId,
          action: r.verify ? "VOUCHER_VERIFIED" : "VOUCHER_REJECTED",
          entityType: "cash_declaration",
          entityId: d.id,
          oldValue: r.verify ? null : { cash: d.cash, voucher: d.voucher },
          newValue: {
            staff: fullName,
            businessDate: d.businessDate,
            amount: v.amountPaise,
            ...(r.verify ? {} : { note, cash: d.cash - v.amountPaise, voucher: d.voucher - v.amountPaise }),
          },
        },
        tx,
      );
      return { fullName, amount: v.amountPaise };
    });
    refresh();
    return {
      ok: true,
      message: r.verify
        ? `Verified ${result.fullName}'s ${formatRupees(result.amount)} voucher.`
        : `Rejected ${result.fullName}'s ${formatRupees(result.amount)} voucher. It is no longer counted in their cash.`,
    };
  });
}

/* ------------------------------------------------------------------ */
/* Staff                                                               */
/* ------------------------------------------------------------------ */

const resendSchema = z.object({
  id: uuidSchema,
  photoId: uuidSchema.optional(),
  description: z
    .string()
    .max(VOUCHER_DESCRIPTION_MAX * 2)
    .optional(),
});

/**
 * After a rejection, the staff member sends it again: a voucher made with a photo gets a new
 * live photo, one made without a photo gets a corrected description. It then waits to be
 * checked again and its amount counts in their cash again. Only while their record is Submitted.
 */
export async function resendVoucher(input: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const { cashVouchers, cashDeclarations, cashVoucherPhotos } = await dataTables();
    // Anyone's own voucher, also when their role has since stopped declaring cash.
    const session = await assertSession();
    const r = parsed(resendSchema, input);
    const photoId = r.photoId?.toLowerCase() ?? null;
    const description = cleanVoucherDescription(r.description);
    if (description.length > VOUCHER_DESCRIPTION_MAX)
      throw new UserError(`Keep the description under ${VOUCHER_DESCRIPTION_MAX} characters.`, { description: "Too long" });
    const { amount, withPhoto } = await withTransaction(async (tx) => {
      const { d, v } = await lockVoucher(tx, r.id);
      if (v.userId !== session.userId) throw new UserError("This voucher is not yours.");
      if (v.status !== "REJECTED") throw new UserError(GONE);
      if (d.status !== "SUBMITTED")
        throw new UserError(d.status === "LOCKED" ? "Your cash is locked. Ask the duty officer." : "Respond to the pending request on your cash first.");
      const now = new Date();
      // A voucher keeps the kind it was made with: a photo is replaced by a photo, a description by a description.
      if (v.photoId) {
        if (!photoId) throw new UserError("Take a new photo of the voucher.");
        const [photo] = await tx
          .select({ id: cashVoucherPhotos.id, by: cashVoucherPhotos.uploadedBy })
          .from(cashVoucherPhotos)
          .where(eq(cashVoucherPhotos.id, photoId));
        const [used] = await tx.select({ id: cashVouchers.id }).from(cashVouchers).where(eq(cashVouchers.photoId, photoId));
        if (!photo || photo.by !== session.userId || used) throw new UserError("The photo could not be found. Take it again.");
        await tx
          .update(cashVouchers)
          .set({ photoId, previousPhotoIds: [...(v.previousPhotoIds ?? []), v.photoId], status: "PENDING", verifiedBy: null, verifiedAt: null, updatedAt: now })
          .where(eq(cashVouchers.id, v.id));
      } else {
        if (!description) throw new UserError("Say what the voucher is for.", { description: "Say what it is for" });
        await tx
          .update(cashVouchers)
          .set({ description, status: "PENDING", verifiedBy: null, verifiedAt: null, updatedAt: now })
          .where(eq(cashVouchers.id, v.id));
      }
      await tx
        .update(cashDeclarations)
        .set({ voucherPaise: d.voucher + v.amountPaise, cashTotalPaise: d.cash + v.amountPaise, version: d.version + 1, updatedAt: now })
        .where(eq(cashDeclarations.id, d.id));
      await dataAudit(
        {
          userId: session.userId,
          action: "VOUCHER_RESENT",
          entityType: "cash_declaration",
          entityId: d.id,
          oldValue: { cash: d.cash, voucher: d.voucher, note: v.note, ...(v.photoId ? {} : { description: v.description }) },
          newValue: {
            staff: session.fullName,
            businessDate: d.businessDate,
            amount: v.amountPaise,
            cash: d.cash + v.amountPaise,
            voucher: d.voucher + v.amountPaise,
            ...(v.photoId ? {} : { description }),
          },
        },
        tx,
      );
      return { amount: v.amountPaise, withPhoto: v.photoId !== null };
    });
    refresh();
    return { ok: true, message: `${withPhoto ? "New photo" : "Voucher"} sent. Your ${formatRupees(amount)} voucher will be checked again.` };
  });
}

/* ------------------------------------------------------------------ */
/* Admin → Settings                                                    */
/* ------------------------------------------------------------------ */

/** Turns the voucher photo on or off for everyone. Logged in the real audit log (it is not test data). */
export async function setVoucherPhoto(input: { enabled: boolean }): Promise<ActionResult> {
  return runAction(async () => {
    const session = await assertCashRules();
    const enabled = parsed(z.object({ enabled: z.boolean() }), input).enabled;
    if ((await getVoucherPhotoSetting()).enabled === enabled) return { ok: true };
    const value = { enabled, since: new Date().toISOString(), byName: session.fullName };
    await atomic([
      db
        .insert(appSettings)
        .values({ key: VOUCHER_PHOTO_KEY, value, updatedBy: session.userId })
        .onConflictDoUpdate({ target: appSettings.key, set: { value, updatedBy: session.userId, updatedAt: new Date() } }),
      auditStatement({ userId: session.userId, action: "VOUCHER_PHOTO_SETTING", entityType: "settings", entityId: VOUCHER_PHOTO_KEY, newValue: { enabled } }),
    ]);
    refresh();
    return { ok: true, message: enabled ? "Voucher photo: on" : "Voucher photo: off" };
  });
}
