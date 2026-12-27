"use server";

import { and, eq, inArray, ne } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";
import { atomic, db, type Tx, withTransaction } from "@kg/db";
import { appSettings, users } from "@kg/db/schema";
import { type ActionResult, runAction, UserError } from "@kg/core/action";
import { auditStatement, dataAudit } from "@kg/core/audit";
import { assertCashRules, assertPermission, assertSession } from "@/lib/auth/dal";
import { COINS, DENOMINATIONS, formatRupees, NOTES, parseAmount, parseCount } from "@kg/core/cash";
import { HANDOVER_NOTE_MAX } from "@/lib/change-cash";
import { CHANGE_CASH_KEY, getChangeCashSetting, getChangeReceivers } from "@/lib/data/change-cash";
import { dataTables } from "@kg/core/test-mode";
import { formatDate } from "@kg/core/dates";
import { uuidSchema } from "@/lib/validation";

const note = z.string().max(HANDOVER_NOTE_MAX * 2);

const CHANGE_CASH_OFF = "Change cash is turned off in Settings. Put it back in your own cash instead.";

function parsed<T>(schema: z.ZodType<T>, input: unknown): T {
  const r = schema.safeParse(input);
  if (!r.success) throw new UserError("Invalid request. Please reload the page.");
  return r.data;
}

const cleanNote = (raw: string | undefined) => {
  const t = (raw ?? "").replace(/\s+/g, " ").trim();
  if (t.length > HANDOVER_NOTE_MAX) throw new UserError(`Keep the note under ${HANDOVER_NOTE_MAX} characters.`);
  return t || null;
};

const GONE = "This change cash was updated meanwhile. The page has been refreshed: check it and try again.";

/** The handover, locked for this transaction, with both names. */
async function lockHandover(tx: Tx, id: string) {
  const { cashHandovers } = await dataTables();
  const [h] = await tx.select().from(cashHandovers).where(eq(cashHandovers.id, id)).for("update");
  if (!h) throw new UserError("This change cash no longer exists. Reload the page.");
  const people = await tx.select({ id: users.id, fullName: users.fullName }).from(users).where(inArray(users.id, [h.fromUserId, h.toUserId]));
  const name = (id: string) => people.find((p) => p.id === id)?.fullName ?? "";
  return { ...h, fromName: name(h.fromUserId), toName: name(h.toUserId) };
}

const auditValue = (h: { fromName: string; toName: string; businessDate: string; amountPaise: number }) => ({
  staff: h.fromName,
  to: h.toName,
  businessDate: h.businessDate,
  amount: h.amountPaise,
});

/* ------------------------------------------------------------------ */
/* The evening person                                                  */
/* ------------------------------------------------------------------ */

const respondSchema = z.object({ id: uuidSchema, accept: z.boolean(), note: note.optional() });

/** The evening person accepts the change cash (and agrees to return it when closing) or rejects it. */
export async function respondChangeCash(input: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const { cashHandovers } = await dataTables();
    const session = await assertSession();
    const v = parsed(respondSchema, input);
    const rejectNote = v.accept ? null : cleanNote(v.note);
    const h = await withTransaction(async (tx) => {
      const h = await lockHandover(tx, v.id);
      if (h.toUserId !== session.userId) throw new UserError("This change cash was not sent to you.");
      if (h.status !== "PENDING") throw new UserError(GONE);
      await tx
        .update(cashHandovers)
        .set({ status: v.accept ? "ACCEPTED" : "REJECTED", rejectNote, respondedAt: new Date() })
        .where(eq(cashHandovers.id, h.id));
      await dataAudit(
        {
          userId: session.userId,
          action: v.accept ? "CHANGE_CASH_ACCEPTED" : "CHANGE_CASH_REJECTED",
          entityType: "cash_declaration",
          entityId: h.declarationId,
          newValue: { ...auditValue(h), ...(rejectNote ? { note: rejectNote } : {}) },
        },
        tx,
      );
      return h;
    });
    refresh();
    return {
      ok: true,
      message: v.accept
        ? `Accepted ${formatRupees(h.amountPaise)} change cash from ${h.fromName}. Return it when you close your cash.`
        : `Rejected. ${h.fromName} has been told.`,
    };
  });
}

const returnSchema = z.object({ id: uuidSchema, returned: z.string().max(40) });

/**
 * "Cash closed": the evening person has closed their own cash and returns the
 * change cash, the same amount they accepted. It goes to the admin.
 */
export async function returnChangeCash(input: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const { cashHandovers, cashDeclarations } = await dataTables();
    const session = await assertSession();
    const v = parsed(returnSchema, input);
    const amount = parseAmount(v.returned);
    if (!amount.ok || amount.value === 0) throw new UserError("Enter the change cash you are returning.", { returned: amount.ok ? "Enter the amount" : amount.error });
    const h = await withTransaction(async (tx) => {
      const h = await lockHandover(tx, v.id);
      if (h.toUserId !== session.userId) throw new UserError("This change cash was not given to you.");
      if (h.status !== "ACCEPTED") throw new UserError(GONE);
      const [mine] = await tx
        .select({ id: cashDeclarations.id })
        .from(cashDeclarations)
        .where(and(eq(cashDeclarations.userId, session.userId), eq(cashDeclarations.businessDate, h.businessDate)));
      if (!mine) throw new UserError("Close your own cash first: submit your cash and card, then press Cash closed.");
      if (amount.value !== h.amountPaise)
        throw new UserError(`You accepted ${formatRupees(h.amountPaise)}. Return exactly that amount.`, {
          returned: `Must be ${formatRupees(h.amountPaise)}`,
        });
      await tx
        .update(cashHandovers)
        .set({ status: "RETURNED", returnedPaise: amount.value, returnedAt: new Date() })
        .where(eq(cashHandovers.id, h.id));
      await dataAudit(
        {
          userId: session.userId,
          action: "CHANGE_CASH_RETURNED",
          entityType: "cash_declaration",
          entityId: h.declarationId,
          newValue: { ...auditValue(h), returned: amount.value },
        },
        tx,
      );
      return h;
    });
    refresh();
    return { ok: true, message: `${formatRupees(h.amountPaise)} change cash returned` };
  });
}

/* ------------------------------------------------------------------ */
/* The giver (Morning / Mid)                                           */
/* ------------------------------------------------------------------ */

const resendSchema = z.object({ id: uuidSchema, toUserId: uuidSchema });

/** After a rejection, the giver hands the same change cash to another evening person. */
export async function resendChangeCash(input: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const { cashHandovers, cashDeclarations } = await dataTables();
    const session = await assertSession();
    const v = parsed(resendSchema, input);
    if (!(await getChangeCashSetting()).enabled) throw new UserError(CHANGE_CASH_OFF);
    const h = await withTransaction(async (tx) => {
      const h = await lockHandover(tx, v.id);
      if (h.fromUserId !== session.userId) throw new UserError("This change cash is not yours.");
      if (h.status !== "REJECTED") throw new UserError(GONE);
      const [d] = await tx
        .select({ change: cashDeclarations.changeOutPaise })
        .from(cashDeclarations)
        .where(eq(cashDeclarations.id, h.declarationId))
        .for("update");
      const [active] = await tx
        .select({ id: cashHandovers.id })
        .from(cashHandovers)
        .where(and(eq(cashHandovers.fromUserId, session.userId), eq(cashHandovers.businessDate, h.businessDate), ne(cashHandovers.status, "REJECTED")));
      if (!d || d.change !== h.amountPaise || active) throw new UserError(GONE);
      const receiver = (await getChangeReceivers(session.userId, h.businessDate)).find((r) => r.id === v.toUserId);
      if (!receiver) throw new UserError("That person can't take change cash. Choose someone from the list.");
      await tx.insert(cashHandovers).values({
        declarationId: h.declarationId,
        businessDate: h.businessDate,
        fromUserId: session.userId,
        toUserId: receiver.id,
        amountPaise: h.amountPaise,
      });
      await dataAudit(
        {
          userId: session.userId,
          action: "CHANGE_CASH_SENT",
          entityType: "cash_declaration",
          entityId: h.declarationId,
          newValue: { staff: h.fromName, to: receiver.fullName, businessDate: h.businessDate, amount: h.amountPaise, after: `rejected by ${h.toName}` },
        },
        tx,
      );
      return { ...h, toName: receiver.fullName };
    });
    refresh();
    return { ok: true, message: `${formatRupees(h.amountPaise)} sent to ${h.toName}` };
  });
}

const putBackSchema = z.object({
  declarationId: uuidSchema,
  version: z.number().int().positive(),
  notes: z.record(z.string().max(8), z.string().max(400)),
  coins: z.string().max(400),
});

/**
 * After a rejection, the giver keeps the change cash: they count it by note,
 * it is added to their notes and coins, and their change cash becomes ₹0.
 * Their cash total stays the same. Only before the admin sends a request or
 * locks the record.
 */
export async function putBackChangeCash(input: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const { cashHandovers, cashDeclarations, cashDeclarationDenominations } = await dataTables();
    const session = await assertSession();
    const v = parsed(putBackSchema, input);
    const added: Record<number, number> = {};
    const errors: Record<string, string> = {};
    for (const d of NOTES) {
      const p = parseCount(v.notes[String(d)] ?? "");
      if (p.ok) added[d] = p.value;
      else errors[`note:${d}`] = p.error;
    }
    const coins = parseAmount(v.coins);
    if (coins.ok) added[COINS] = coins.value;
    else errors.coins = coins.error;
    if (Object.keys(errors).length) throw new UserError("Please correct the highlighted amounts.", errors);
    const total = DENOMINATIONS.reduce((s, d) => s + d * (added[d] ?? 0), 0);
    const change = await withTransaction(async (tx) => {
      const [d] = await tx.select().from(cashDeclarations).where(eq(cashDeclarations.id, v.declarationId)).for("update");
      if (!d || d.userId !== session.userId) throw new UserError("This cash record is not yours.");
      if (d.version !== v.version || d.changeOutPaise === 0) throw new UserError(GONE);
      if (d.status !== "SUBMITTED")
        throw new UserError(
          d.status === "LOCKED"
            ? "Your cash is locked. Send the change cash to someone else."
            : "Respond to the pending request on your cash first.",
        );
      const handovers = await tx.select({ status: cashHandovers.status }).from(cashHandovers).where(eq(cashHandovers.declarationId, d.id));
      if (handovers.some((x) => x.status !== "REJECTED")) throw new UserError(GONE);
      if (total !== d.changeOutPaise)
        throw new UserError(`The notes and coins must add up to the change cash, ${formatRupees(d.changeOutPaise)} (now ${formatRupees(total)}).`);
      const lines = await tx
        .select({ denomination: cashDeclarationDenominations.denominationPaise, count: cashDeclarationDenominations.count })
        .from(cashDeclarationDenominations)
        .where(eq(cashDeclarationDenominations.declarationId, d.id));
      const before = Object.fromEntries(lines.map((l) => [l.denomination, l.count]));
      const after = Object.fromEntries(DENOMINATIONS.map((x) => [x, (before[x] ?? 0) + (added[x] ?? 0)]));
      await tx.delete(cashDeclarationDenominations).where(eq(cashDeclarationDenominations.declarationId, d.id));
      await tx
        .insert(cashDeclarationDenominations)
        .values(DENOMINATIONS.map((x) => ({ declarationId: d.id, denominationPaise: x, count: after[x] })));
      await tx
        .update(cashDeclarations)
        .set({ changeOutPaise: 0, version: d.version + 1, updatedAt: new Date() })
        .where(eq(cashDeclarations.id, d.id));
      await dataAudit(
        {
          userId: session.userId,
          action: "CHANGE_CASH_PUT_BACK",
          entityType: "cash_declaration",
          entityId: d.id,
          oldValue: { counts: before, change: d.changeOutPaise },
          newValue: { staff: session.fullName, businessDate: d.businessDate, counts: after, change: 0, cash: d.cashTotalPaise },
        },
        tx,
      );
      return d.changeOutPaise;
    });
    refresh();
    return { ok: true, message: `${formatRupees(change)} returned to your cash` };
  });
}

/** The giver has seen that their change cash was handed over and closed. */
export async function dismissChangeCashNotice(input: { id: string }): Promise<ActionResult> {
  return runAction(async () => {
    const { cashHandovers } = await dataTables();
    const session = await assertSession();
    const id = parsed(uuidSchema, input?.id);
    await withTransaction(async (tx) => {
      const h = await lockHandover(tx, id);
      if (h.fromUserId !== session.userId) throw new UserError("This change cash is not yours.");
      if (h.status === "CONFIRMED" && !h.giverSeenAt) await tx.update(cashHandovers).set({ giverSeenAt: new Date() }).where(eq(cashHandovers.id, h.id));
    });
    refresh();
    return { ok: true };
  });
}

/* ------------------------------------------------------------------ */
/* The admin                                                           */
/* ------------------------------------------------------------------ */

const adminSchema = z.object({ id: uuidSchema, accept: z.boolean(), note: note.optional() });

/**
 * Accept: the change cash is closed and the giver is told. Send back: it goes
 * back to the evening person (with the admin's note) to fix and close again.
 */
export async function reviewChangeCash(input: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const { cashHandovers } = await dataTables();
    const session = await assertPermission("cash");
    const v = parsed(adminSchema, input);
    const adminNote = v.accept ? null : cleanNote(v.note);
    if (!v.accept && !adminNote) throw new UserError("Write what needs fixing, so the staff member knows.", { note: "Write a note" });
    const h = await withTransaction(async (tx) => {
      const h = await lockHandover(tx, v.id);
      // Like any cash record, change cash is never closed or sent back by someone who gave or took it.
      if (h.fromUserId === session.userId || h.toUserId === session.userId)
        throw new UserError("This is your own change cash. Someone else with access to Cash & Card accepts it.");
      if (h.status !== "RETURNED") throw new UserError(GONE);
      const now = new Date();
      await tx
        .update(cashHandovers)
        .set(
          v.accept
            ? { status: "CONFIRMED", confirmedAt: now, confirmedBy: session.userId, adminNote: null }
            : { status: "ACCEPTED", adminNote, returnedPaise: null, returnedAt: null },
        )
        .where(eq(cashHandovers.id, h.id));
      await dataAudit(
        {
          userId: session.userId,
          action: v.accept ? "CHANGE_CASH_CONFIRMED" : "CHANGE_CASH_SENT_BACK",
          entityType: "cash_declaration",
          entityId: h.declarationId,
          newValue: { ...auditValue(h), ...(adminNote ? { note: adminNote } : {}) },
        },
        tx,
      );
      return h;
    });
    refresh();
    return {
      ok: true,
      message: v.accept
        ? `Closed: ${formatRupees(h.amountPaise)} change cash from ${h.fromName} to ${h.toName} (${formatDate(h.businessDate)}). ${h.fromName} has been told.`
        : `Sent back to ${h.toName} with your note.`,
    };
  });
}


/* ------------------------------------------------------------------ */
/* Admin → Settings                                                    */
/* ------------------------------------------------------------------ */

/** Turns change cash on or off for everyone. Logged in the real audit log (it is not test data). */
export async function setChangeCash(input: { enabled: boolean }): Promise<ActionResult> {
  return runAction(async () => {
    const session = await assertCashRules();
    const enabled = parsed(z.object({ enabled: z.boolean() }), input).enabled;
    if ((await getChangeCashSetting()).enabled === enabled) return { ok: true };
    const value = { enabled, since: new Date().toISOString(), byName: session.fullName };
    await atomic([
      db
        .insert(appSettings)
        .values({ key: CHANGE_CASH_KEY, value, updatedBy: session.userId })
        .onConflictDoUpdate({ target: appSettings.key, set: { value, updatedBy: session.userId, updatedAt: new Date() } }),
      auditStatement({ userId: session.userId, action: "CHANGE_CASH_SETTING", entityType: "settings", entityId: CHANGE_CASH_KEY, newValue: { enabled } }),
    ]);
    refresh();
    return { ok: true, message: enabled ? "Change cash: on" : "Change cash: off" };
  });
}
