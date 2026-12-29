"use server";

import { randomUUID } from "node:crypto";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";
import { atomic, db, type Tx, withTransaction } from "@kg/db";
import { dataTables, isTestMode } from "@kg/core/test-mode";
import { appSettings, roles, users } from "@kg/db/schema";
import { type ActionResult, runAction, UserError } from "@kg/core/action";
import { auditInto, auditStatement, auditTable, dataAudit } from "@kg/core/audit";
import { assertCashRules, assertPermission, assertSession } from "@/lib/auth/dal";
import { cashTotal, DENOMINATIONS, formatRupees, fullCounts, parseDeclaration, parseOptionalAmount, reconcile } from "@kg/core/cash";
import { getRoster } from "@/lib/data/allocation";
import { billedInVista, CASH_LOCK_APPROVAL_KEY, getCashDay, getCashLockApproval, getVoucherPhotoSetting } from "@/lib/data/cash";
import { getMyShift } from "@/lib/data/shifts";
import { declaresCash } from "@/lib/data/staff-filter";
import { addDays, formatDate, formatTime, getBusinessDate, isIsoDate } from "@kg/core/dates";
import { canGiveChange } from "@/lib/change-cash";
import { getChangeCashSetting, getChangeReceivers } from "@/lib/data/change-cash";
import { formatClock, formatDuration, type Shift, WEEK_OFF } from "@/lib/shifts";
import { uuidSchema } from "@/lib/validation";
import { MAX_VOUCHERS } from "@kg/core/vouchers";

const text = z.string().max(400);
const declarationSchema = z.object({
  notes: z.record(z.string().max(8), text),
  coins: text,
  card: text,
  change: text.optional(),
  changeTo: z.string().max(40).optional(),
  vouchers: z
    .array(z.object({ amount: text, photoId: z.string().max(40), description: text.optional() }))
    .max(MAX_VOUCHERS * 2)
    .optional(),
});
const versionSchema = z.number().int().positive();

function parsed<T>(schema: z.ZodType<T>, input: unknown): T {
  const r = schema.safeParse(input);
  if (!r.success) throw new UserError("Invalid request. Please reload the page.");
  return r.data;
}

/** Figures typed on a form → validated note counts and totals (server-side; client totals are never used). */
function figuresFrom(input: unknown, options?: { voucherPhoto: boolean }) {
  const raw = parsed(declarationSchema, input);
  const result = parseDeclaration(raw, options);
  if (!result.ok) throw new UserError(result.errors.form ?? "Please correct the highlighted amounts.", result.errors);
  return result.figures;
}

const lineRows = (declarationId: string, counts: Record<number, number>) =>
  DENOMINATIONS.map((d) => ({ declarationId, denominationPaise: d, count: counts[d] ?? 0 }));

const figuresJson = (counts: Record<number, number>, card: number) => ({
  counts: Object.fromEntries(DENOMINATIONS.map((d) => [String(d), counts[d] ?? 0])),
  card,
});

async function linesOf(tx: Tx, declarationId: string) {
  const { cashDeclarationDenominations } = await dataTables();
  const rows = await tx
    .select({ denomination: cashDeclarationDenominations.denominationPaise, count: cashDeclarationDenominations.count })
    .from(cashDeclarationDenominations)
    .where(eq(cashDeclarationDenominations.declarationId, declarationId));
  return fullCounts(rows);
}

async function lockDeclaration(tx: Tx, declarationId: string) {
  const { cashDeclarations } = await dataTables();
  // Lock the declaration alone: FOR UPDATE OF cannot name a schema-qualified table (test mode).
  const [d] = await tx
    .select({
      id: cashDeclarations.id,
      userId: cashDeclarations.userId,
      businessDate: cashDeclarations.businessDate,
      status: cashDeclarations.status,
      cash: cashDeclarations.cashTotalPaise,
      card: cashDeclarations.cardTotalPaise,
      change: cashDeclarations.changeOutPaise,
      voucher: cashDeclarations.voucherPaise,
      version: cashDeclarations.version,
    })
    .from(cashDeclarations)
    .where(eq(cashDeclarations.id, declarationId))
    .for("update");
  if (!d) throw new UserError("This cash record no longer exists. Reload the page.");
  const [person] = await tx.select({ fullName: users.fullName }).from(users).where(eq(users.id, d.userId));
  return { ...d, fullName: person?.fullName ?? "" };
}

async function lockRecon(tx: Tx, userId: string, businessDate: string) {
  const { cashReconciliations } = await dataTables();
  const [r] = await tx
    .select()
    .from(cashReconciliations)
    .where(and(eq(cashReconciliations.userId, userId), eq(cashReconciliations.businessDate, businessDate)))
    .for("update");
  return r ?? null;
}

async function lockRequest(tx: Tx, requestId: string) {
  const { cashRequests } = await dataTables();
  const [r] = await tx.select().from(cashRequests).where(eq(cashRequests.id, requestId)).for("update");
  if (!r) throw new UserError("This request no longer exists. Reload the page.");
  return r;
}

/**
 * Locks a request's declaration, then the request itself: the same order the
 * admin's lock and edit paths use (declaration first), so two people acting on
 * one record at once wait for each other instead of deadlocking.
 */
async function lockRequestAndDeclaration(tx: Tx, requestId: string) {
  const { cashRequests } = await dataTables();
  const [peek] = await tx.select({ declarationId: cashRequests.declarationId }).from(cashRequests).where(eq(cashRequests.id, requestId));
  if (!peek) throw new UserError("This request no longer exists. Reload the page.");
  const d = await lockDeclaration(tx, peek.declarationId);
  const req = await lockRequest(tx, requestId);
  if (req.declarationId !== d.id) throw new UserError("This request changed. Reload the page.");
  return { req, d };
}

/**
 * Nobody reconciles, corrects, locks or reopens their own cash: their record is
 * handled by someone else with access to Cash & Card.
 */
const OWN_CASH = "This is your own cash. Someone else with access to Cash & Card reconciles and locks it.";
function assertNotOwn(sessionUserId: string, recordUserId: string) {
  if (sessionUserId === recordUserId) throw new UserError(OWN_CASH);
}

const STALE = "This person's cash record changed since you opened the page. It has been refreshed: check the figures and try again.";

/**
 * The person chosen for change cash: the giver's shift must hand change
 * over (Morning / Mid) and the receiver must be an active staff member
 * of any section (not themselves). Errors point at the form's change fields.
 */
async function changeReceiver(giverId: string, businessDate: string, worksAs: Shift | null, changeTo: string | undefined) {
  if (!(await isTestMode()) && !canGiveChange(worksAs))
    throw new UserError("Only Morning and Mid shift staff hand over change cash. Leave Change cash empty.", { change: "Not for your shift" });
  if (!changeTo) throw new UserError("Choose who you are giving the change cash to.", { changeTo: "Choose a person" });
  const receiver = (await getChangeReceivers(giverId, businessDate)).find((r) => r.id === changeTo);
  if (!receiver) throw new UserError("That person can't take change cash today. Choose someone from the list.", { changeTo: "Choose again" });
  return receiver;
}

/**
 * The photos chosen for vouchers: each taken by this person with the app's
 * camera screen and not yet on any voucher.
 */
async function assertVoucherPhotos(userId: string, vouchers: { photoId: string | null }[]) {
  if (vouchers.every((v) => v.photoId === null)) return;
  const { cashVoucherPhotos, cashVouchers } = await dataTables();
  const ids = vouchers.flatMap((v) => (v.photoId ? [v.photoId] : []));
  const [photos, used] = await Promise.all([
    db
      .select({ id: cashVoucherPhotos.id })
      .from(cashVoucherPhotos)
      .where(and(inArray(cashVoucherPhotos.id, ids), eq(cashVoucherPhotos.uploadedBy, userId))),
    db.select({ id: cashVouchers.photoId }).from(cashVouchers).where(inArray(cashVouchers.photoId, ids)),
  ]);
  const ok = new Set(photos.map((p) => p.id));
  const taken = new Set(used.map((u) => u.id));
  const errors: Record<string, string> = {};
  vouchers.forEach((v, i) => {
    if (v.photoId && (!ok.has(v.photoId) || taken.has(v.photoId))) errors[`voucherPhoto:${i}`] = "Take the photo again.";
  });
  if (Object.keys(errors).length) throw new UserError("A voucher photo could not be found. Take it again.", errors);
}

/* ------------------------------------------------------------------ */
/* Staff                                                               */
/* ------------------------------------------------------------------ */

/**
 * Submits today's cash (note counts and coins) and card total. One per person
 * per business day; after this only the admin can correct it (with the
 * staff member's approval).
 */
export async function submitCash(input: { businessDate: string; figures: unknown }): Promise<ActionResult> {
  return runAction(async () => {
    const { cashDeclarations, cashDeclarationDenominations, cashHandovers, cashVouchers } = await dataTables();
    const session = await assertSession();
    const f = figuresFrom(input?.figures, { voucherPhoto: (await getVoucherPhotoSetting()).enabled });
    // Change cash goes from a Morning / Mid person to an Evening person on the roster, so only by people on the roster.
    if (f.change > 0 && !(session.access.onRoster && session.access.declaresCash))
      throw new UserError("Only people on the Duty Roster hand over change cash. Leave Change cash empty.", { change: "Not for your role" });
    if (f.change > 0 && !(await getChangeCashSetting()).enabled)
      throw new UserError("Change cash is turned off. Leave Change cash empty and count it with your cash.", { change: "Change cash is off" });
    const changeTo = f.change > 0 ? parsed(declarationSchema, input?.figures).changeTo : undefined;
    const day = await getCashDay(session);
    if (input?.businessDate !== day.businessDate) throw new UserError("The business date has changed since this page was opened. Please reload the page.");
    const shift = day.shift?.name ?? "";
    if (day.state === "WEEK_OFF")
      throw new UserError("You are on week off today, so you cannot declare cash and card. Ask the admin to change your shift if you worked.");
    if (day.state === "NOT_IN_VISTA")
      throw new UserError("You are not in Vista's shift summary for this day, so there is no cash and card to declare. If you did bill, tell the admin.");
    if (day.state === "NOT_IN_ROLE") throw new UserError("Your role does not declare cash and card. If you did bill, tell the admin.");
    if (day.state === "NO_CASH_SECTION") throw new UserError("Your section today does not declare cash and card. If you did bill, tell the admin.");
    if (day.state === "NOT_YET") throw new UserError(`Cash declaration opens when your ${shift} shift starts, at ${formatClock(day.shift!.startMinute)}.`);
    if (day.state === "CLOSED")
      throw new UserError(`Cash declaration for your ${shift} shift closed at ${formatTime(day.closesAt)}. Ask the admin to reopen it.`);
    const receiver = f.change > 0 ? await changeReceiver(session.userId, input.businessDate, day.shift?.worksAs ?? null, changeTo) : null;
    await assertVoucherPhotos(session.userId, f.vouchers);
    const id = randomUUID();
    const audits = await auditTable();
    await atomic([
      db.insert(cashDeclarations).values({
        id,
        userId: session.userId,
        businessDate: input.businessDate,
        cashTotalPaise: f.cash,
        cardTotalPaise: f.card,
        changeOutPaise: f.change,
        voucherPaise: f.voucher,
      }),
      db.insert(cashDeclarationDenominations).values(lineRows(id, f.counts)),
      ...(f.vouchers.length
        ? [
            db.insert(cashVouchers).values(
              f.vouchers.map((v) => ({
                declarationId: id,
                userId: session.userId,
                businessDate: input.businessDate,
                amountPaise: v.amount,
                photoId: v.photoId,
                description: v.description,
              })),
            ),
          ]
        : []),
      auditInto(audits, {
        userId: session.userId,
        action: "CASH_SUBMITTED",
        entityType: "cash_declaration",
        entityId: id,
        newValue: {
          staff: session.fullName,
          businessDate: input.businessDate,
          ...figuresJson(f.counts, f.card),
          cash: f.cash,
          ...(receiver ? { change: f.change, changeTo: receiver.fullName } : {}),
          ...(f.vouchers.length ? { voucher: f.voucher, vouchers: f.vouchers.length } : {}),
        },
      }),
      ...(receiver
        ? [
            db.insert(cashHandovers).values({
              declarationId: id,
              businessDate: input.businessDate,
              fromUserId: session.userId,
              toUserId: receiver.id,
              amountPaise: f.change,
            }),
            auditInto(audits, {
              userId: session.userId,
              action: "CHANGE_CASH_SENT",
              entityType: "cash_declaration",
              entityId: id,
              newValue: { staff: session.fullName, to: receiver.fullName, businessDate: input.businessDate, amount: f.change },
            }),
          ]
        : []),
    ]);
    refresh();
    const vouchers = f.vouchers.length
      ? ` ${f.vouchers.length === 1 ? "Your voucher" : `Your ${f.vouchers.length} vouchers`} (${formatRupees(f.voucher)}) will be checked by the duty officer.`
      : "";
    return {
      ok: true,
      message:
        (receiver
          ? `Submitted: cash ${formatRupees(f.cash)} (incl. ${formatRupees(f.change)} change cash for ${receiver.fullName}), card ${formatRupees(f.card)}. ${receiver.fullName} has been asked to accept the change cash.`
          : `Submitted: cash ${formatRupees(f.cash)}, card ${formatRupees(f.card)}.`) + vouchers,
    };
  });
}

/** The staff member approves the admin's correction: the corrected figures become their declaration. */
export async function approveCashEdit(input: { requestId: string }): Promise<ActionResult> {
  return runAction(async () => {
    const { cashDeclarations, cashDeclarationDenominations, cashRequests } = await dataTables();
    // Their own record, whatever their role is now.
    const session = await assertSession();
    const requestId = parsed(uuidSchema, input?.requestId);
    await withTransaction(async (tx) => {
      const { req, d } = await lockRequestAndDeclaration(tx, requestId);
      if (d.userId !== session.userId) throw new UserError("This request is not yours.");
      if (req.kind !== "EDIT" || req.status !== "PENDING" || d.status !== "EDIT_PENDING")
        throw new UserError("This request was withdrawn by the admin. Reload the page.");
      const after = (req.changes as { after?: { counts?: Record<string, number>; card?: number } } | null)?.after;
      const counts = fullCounts(Object.entries(after?.counts ?? {}).map(([k, v]) => ({ denomination: Number(k), count: Number(v) })));
      const card = Number(after?.card ?? NaN);
      if (cashTotal(counts) + d.change + d.voucher !== req.cashPaise || card !== req.cardPaise) throw new Error("cash request snapshot mismatch");
      const before = await linesOf(tx, d.id);
      const now = new Date();
      await tx.delete(cashDeclarationDenominations).where(eq(cashDeclarationDenominations.declarationId, d.id));
      await tx.insert(cashDeclarationDenominations).values(lineRows(d.id, counts));
      await tx
        .update(cashDeclarations)
        .set({ cashTotalPaise: req.cashPaise, cardTotalPaise: req.cardPaise, status: "SUBMITTED", version: d.version + 1, updatedAt: now })
        .where(eq(cashDeclarations.id, d.id));
      await tx.update(cashRequests).set({ status: "APPROVED", respondedAt: now }).where(eq(cashRequests.id, req.id));
      await dataAudit(
        {
          userId: session.userId,
          action: "CASH_EDIT_APPROVED",
          entityType: "cash_declaration",
          entityId: d.id,
          oldValue: { ...figuresJson(before, d.card), cash: d.cash },
          newValue: { staff: d.fullName, businessDate: d.businessDate, ...figuresJson(counts, card), cash: req.cashPaise },
        },
        tx,
      );
    });
    refresh();
    return { ok: true, message: "Approved. The admin will now lock today's cash." };
  });
}

/** The staff member OKs the final figures: the record is locked for good. */
export async function confirmCashLock(input: { requestId: string }): Promise<ActionResult> {
  return runAction(async () => {
    const { cashDeclarations, cashReconciliations, cashRequests } = await dataTables();
    // Their own record, whatever their role is now.
    const session = await assertSession();
    const requestId = parsed(uuidSchema, input?.requestId);
    await withTransaction(async (tx) => {
      const { req, d } = await lockRequestAndDeclaration(tx, requestId);
      if (d.userId !== session.userId) throw new UserError("This request is not yours.");
      if (d.status === "LOCKED") throw new UserError("The admin has already locked this record. Reload the page.");
      if (req.kind !== "LOCK" || req.status !== "PENDING" || d.status !== "LOCK_PENDING")
        throw new UserError("This request was withdrawn by the admin. Reload the page.");
      const r = await lockRecon(tx, d.userId, d.businessDate);
      // What the staff member was shown must be exactly what gets locked.
      if (
        !r ||
        r.expectedCashPaise !== req.expectedCashPaise ||
        r.expectedCardPaise !== req.expectedCardPaise ||
        d.cash !== req.cashPaise ||
        d.card !== req.cardPaise
      )
        throw new UserError("The figures changed since this request was sent. Ask the admin to send it again.");
      const result = reconcile({ cash: d.cash, card: d.card }, { cash: req.expectedCashPaise, card: req.expectedCardPaise });
      const now = new Date();
      await tx
        .update(cashReconciliations)
        .set({
          cashDiffPaise: result.cashDiff,
          cardDiffPaise: result.cardDiff,
          overallDiffPaise: result.overall,
          lockedBy: req.requestedBy,
          lockedAt: now,
          updatedAt: now,
        })
        .where(and(eq(cashReconciliations.userId, d.userId), eq(cashReconciliations.businessDate, d.businessDate)));
      await tx.update(cashRequests).set({ status: "APPROVED", respondedAt: now }).where(eq(cashRequests.id, req.id));
      await tx.update(cashDeclarations).set({ status: "LOCKED", updatedAt: now }).where(eq(cashDeclarations.id, d.id));
      await dataAudit(
        {
          userId: session.userId,
          action: "CASH_LOCKED",
          entityType: "cash_declaration",
          entityId: d.id,
          newValue: {
            staff: d.fullName,
            businessDate: d.businessDate,
            cash: d.cash,
            card: d.card,
            vistaCash: req.expectedCashPaise,
            vistaCard: req.expectedCardPaise,
            summary: result.summary,
          },
        },
        tx,
      );
    });
    refresh();
    return { ok: true, message: "Done. Today's cash is locked." };
  });
}

/** The staff member has seen that the admin locked their cash (without asking them): the notice goes away. */
export async function dismissCashLockNotice(input: { declarationId: string }): Promise<ActionResult> {
  return runAction(async () => {
    const { cashLockNotices } = await dataTables();
    const session = await assertSession();
    const declarationId = parsed(uuidSchema, input?.declarationId);
    await db
      .update(cashLockNotices)
      .set({ seenAt: new Date() })
      .where(and(eq(cashLockNotices.declarationId, declarationId), eq(cashLockNotices.userId, session.userId), isNull(cashLockNotices.seenAt)));
    refresh();
    return { ok: true };
  });
}

/* ------------------------------------------------------------------ */
/* Admin                                                               */
/* ------------------------------------------------------------------ */

const vistaSchema = z.object({ userId: uuidSchema, businessDate: z.string(), cash: text, card: text });

/**
 * Saves a person's Vista cash and card figures for a day (blank = not entered
 * yet). Allowed before the person submits; refused while a request waits for
 * them or once locked. Every change is audited with the old and new values.
 */
export async function saveVistaFigures(input: unknown): Promise<ActionResult<{ cash: number | null; card: number | null }>> {
  return runAction(async () => {
    const { cashDeclarations, cashReconciliations } = await dataTables();
    const session = await assertPermission("cash");
    const v = parsed(vistaSchema, input);
    assertNotOwn(session.userId, v.userId);
    if (!isIsoDate(v.businessDate) || v.businessDate > getBusinessDate()) throw new UserError("Pick a valid business date.");
    const cash = parseOptionalAmount(v.cash);
    const card = parseOptionalAmount(v.card);
    if (!cash.ok || !card.ok)
      throw new UserError("Please correct the Vista amounts.", {
        ...(cash.ok ? {} : { vistaCash: cash.error }),
        ...(card.ok ? {} : { vistaCard: card.error }),
      });
    const weekOff = !(await isTestMode()) && (await getRoster(v.businessDate))[v.userId] === WEEK_OFF;
    const saved = await withTransaction(async (tx) => {
      const [person] = await tx
        .select({ fullName: users.fullName, declaresCash })
        .from(users)
        .innerJoin(roles, eq(roles.id, users.roleId))
        .where(eq(users.id, v.userId));
      const [d] = await tx
        .select({ id: cashDeclarations.id, status: cashDeclarations.status })
        .from(cashDeclarations)
        .where(and(eq(cashDeclarations.userId, v.userId), eq(cashDeclarations.businessDate, v.businessDate)))
        .for("update");
      // Someone whose role doesn't declare cash: only a day they billed in Vista, or a record they already made.
      if (!person || (!person.declaresCash && !d && !(await billedInVista(v.userId, v.businessDate))))
        throw new UserError("This person does not declare cash and card.");
      // Week off: no declaration is possible, so no Vista figures either (a record made before the roster changed can still be finished).
      if (!d && weekOff) throw new UserError("This person is on week off that day and does not declare cash and card.");
      if (d && d.status !== "SUBMITTED")
        throw new UserError(
          d.status === "LOCKED" ? "This record is locked; its Vista figures can no longer change." : "A request is pending for this person. Cancel it first.",
        );
      const r = await lockRecon(tx, v.userId, v.businessDate);
      const old = { cash: r?.expectedCashPaise ?? null, card: r?.expectedCardPaise ?? null };
      if (old.cash === cash.value && old.card === card.value) return null;
      const now = new Date();
      if (r)
        await tx
          .update(cashReconciliations)
          .set({ expectedCashPaise: cash.value, expectedCardPaise: card.value, enteredBy: session.userId, updatedAt: now })
          .where(and(eq(cashReconciliations.userId, v.userId), eq(cashReconciliations.businessDate, v.businessDate)));
      else
        await tx
          .insert(cashReconciliations)
          .values({
            userId: v.userId,
            businessDate: v.businessDate,
            expectedCashPaise: cash.value,
            expectedCardPaise: card.value,
            enteredBy: session.userId,
          })
          // Another admin may have saved this person's first figures a moment ago: last save wins.
          .onConflictDoUpdate({
            target: [cashReconciliations.userId, cashReconciliations.businessDate],
            set: { expectedCashPaise: cash.value, expectedCardPaise: card.value, enteredBy: session.userId, updatedAt: new Date() },
          });
      await dataAudit(
        {
          userId: session.userId,
          action: "CASH_VISTA_SAVED",
          entityType: "cash_declaration",
          entityId: d?.id ?? `${v.userId}:${v.businessDate}`,
          oldValue: { vistaCash: old.cash, vistaCard: old.card },
          newValue: { staff: person.fullName, businessDate: v.businessDate, vistaCash: cash.value, vistaCard: card.value },
        },
        tx,
      );
      return { cash: cash.value, card: card.value };
    });
    if (saved) refresh();
    return { ok: true, data: saved ?? { cash: cash.value, card: card.value } };
  });
}

const editSchema = z.object({ declarationId: uuidSchema, version: versionSchema, figures: z.unknown() });

/**
 * The admin corrects a staff member's figures. Nothing changes yet: the staff
 * member is asked to approve the corrected figures (with the resulting
 * shortage or excess, so the Vista figures must be entered first).
 */
export async function requestCashEdit(input: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const { cashDeclarations, cashRequests } = await dataTables();
    const session = await assertPermission("cash");
    const v = parsed(editSchema, input);
    const typed = figuresFrom(v.figures);
    await withTransaction(async (tx) => {
      const d = await lockDeclaration(tx, v.declarationId);
      assertNotOwn(session.userId, d.userId);
      if (d.version !== v.version) throw new UserError(STALE);
      // The admin corrects notes, coins and card; the change cash handed over and the vouchers stay as they are.
      const f = { counts: typed.counts, card: typed.card, cash: cashTotal(typed.counts) + d.change + d.voucher };
      if (d.status !== "SUBMITTED") throw new UserError("A request is already waiting for this person, or the record is locked.");
      const r = await lockRecon(tx, d.userId, d.businessDate);
      if (r?.expectedCashPaise == null || r.expectedCardPaise == null)
        throw new UserError("Enter the Vista cash and card figures first: the staff member is shown the resulting shortage.");
      const before = await linesOf(tx, d.id);
      if (DENOMINATIONS.every((x) => (before[x] ?? 0) === (f.counts[x] ?? 0)) && d.card === f.card)
        throw new UserError("Nothing changed: the figures are the same as submitted.");
      await tx.insert(cashRequests).values({
        declarationId: d.id,
        kind: "EDIT",
        changes: { before: figuresJson(before, d.card), after: figuresJson(f.counts, f.card) },
        cashPaise: f.cash,
        cardPaise: f.card,
        expectedCashPaise: r.expectedCashPaise,
        expectedCardPaise: r.expectedCardPaise,
        requestedBy: session.userId,
      });
      await tx
        .update(cashDeclarations)
        .set({ status: "EDIT_PENDING", version: d.version + 1, updatedAt: new Date() })
        .where(eq(cashDeclarations.id, d.id));
      await dataAudit(
        {
          userId: session.userId,
          action: "CASH_EDIT_REQUESTED",
          entityType: "cash_declaration",
          entityId: d.id,
          oldValue: { ...figuresJson(before, d.card), cash: d.cash },
          newValue: { staff: d.fullName, businessDate: d.businessDate, ...figuresJson(f.counts, f.card), cash: f.cash },
        },
        tx,
      );
    });
    refresh();
    return { ok: true, message: "Sent to the staff member for approval." };
  });
}

/**
 * `approval`: whether the admin's page asked the staff member's OK (Settings), so the lock does what they were shown.
 * `vistaCash`/`vistaCard`: the Vista figures the confirmation showed. Saving Vista figures doesn't change the
 * record's version, so these catch a change made meanwhile on another device (optional for pages opened before).
 */
const paiseSchema = z.number().int().nonnegative().max(1_000_000_000_00);
const lockSchema = z.object({
  declarationId: uuidSchema,
  version: versionSchema,
  vistaCash: paiseSchema.optional(),
  vistaCard: paiseSchema.optional(),
});
type LockItem = z.output<typeof lockSchema>;
const lockOneSchema = lockSchema.extend({ approval: z.boolean() });

/** The Vista figures to lock with: both entered, and still the ones the admin's confirmation showed. */
function vistaFigures(fullName: string, r: { expectedCashPaise: number | null; expectedCardPaise: number | null } | undefined, item: LockItem) {
  if (r?.expectedCashPaise == null || r.expectedCardPaise == null) throw new UserError(`${fullName}: enter the Vista cash and card figures first.`);
  if ((item.vistaCash !== undefined && item.vistaCash !== r.expectedCashPaise) || (item.vistaCard !== undefined && item.vistaCard !== r.expectedCardPaise))
    throw new UserError(STALE);
  return { cash: r.expectedCashPaise, card: r.expectedCardPaise };
}

/**
 * A change-cash handover the receiver has not answered yet may still be
 * rejected, and a voucher not yet checked may still be rejected: either
 * changes this person's figures, so their record waits for it.
 */
async function assertNoPendingChange(tx: Tx, d: { id: string; change: number; voucher: number; fullName: string }) {
  const { cashHandovers, cashVouchers } = await dataTables();
  if (d.change > 0) {
    const [pending] = await tx
      .select({ id: cashHandovers.id })
      .from(cashHandovers)
      .where(and(eq(cashHandovers.declarationId, d.id), eq(cashHandovers.status, "PENDING")))
      .limit(1);
    if (pending)
      throw new UserError(`${d.fullName}: the change cash they handed over has not been accepted yet. Lock after the receiver accepts or rejects it.`);
  }
  const [voucher] = await tx
    .select({ id: cashVouchers.id })
    .from(cashVouchers)
    .where(and(eq(cashVouchers.declarationId, d.id), eq(cashVouchers.status, "PENDING")))
    .limit(1);
  if (voucher) throw new UserError(`${d.fullName}: a voucher has not been checked yet. Verify or reject it, then lock.`);
}

async function sendLock(tx: Tx, adminId: string, item: LockItem) {
  const { cashDeclarations, cashRequests } = await dataTables();
  const d = await lockDeclaration(tx, item.declarationId);
  assertNotOwn(adminId, d.userId);
  if (d.version !== item.version) throw new UserError(STALE);
  if (d.status !== "SUBMITTED") throw new UserError(`${d.fullName}: a request is already waiting, or the record is locked.`);
  await assertNoPendingChange(tx, d);
  const r = await lockRecon(tx, d.userId, d.businessDate);
  const vista = vistaFigures(d.fullName, r, item);
  const result = reconcile({ cash: d.cash, card: d.card }, { cash: vista.cash, card: vista.card });
  await tx.insert(cashRequests).values({
    declarationId: d.id,
    kind: "LOCK",
    cashPaise: d.cash,
    cardPaise: d.card,
    expectedCashPaise: vista.cash,
    expectedCardPaise: vista.card,
    requestedBy: adminId,
  });
  await tx
    .update(cashDeclarations)
    .set({ status: "LOCK_PENDING", version: d.version + 1, updatedAt: new Date() })
    .where(eq(cashDeclarations.id, d.id));
  await dataAudit(
    {
      userId: adminId,
      action: "CASH_LOCK_REQUESTED",
      entityType: "cash_declaration",
      entityId: d.id,
      newValue: {
        staff: d.fullName,
        businessDate: d.businessDate,
        cash: d.cash,
        card: d.card,
        vistaCash: vista.cash,
        vistaCard: vista.card,
        summary: result.summary,
      },
    },
    tx,
  );
  return d.fullName;
}

/**
 * Staff OK before locking is off: the admin locks the record now and the staff
 * member is told. Only from Submitted (a correction waiting for the staff
 * member's approval blocks it), or from a lock request sent while the setting
 * was on (the request is withdrawn).
 */
async function lockNow(tx: Tx, adminId: string, item: LockItem, { skipLocked = false } = {}): Promise<string | null> {
  const { cashDeclarations, cashReconciliations, cashRequests, cashLockNotices } = await dataTables();
  const d = await lockDeclaration(tx, item.declarationId);
  // "Lock all ready": someone who pressed OK on an earlier lock request a moment ago is already done.
  if (skipLocked && d.status === "LOCKED") return null;
  assertNotOwn(adminId, d.userId);
  if (d.version !== item.version) throw new UserError(STALE);
  if (d.status === "EDIT_PENDING") throw new UserError(`${d.fullName}: a correction is waiting for their approval. It can be locked after they approve.`);
  if (d.status === "LOCKED") throw new UserError(`${d.fullName}: this record is already locked.`);
  await assertNoPendingChange(tx, d);
  const r = await lockRecon(tx, d.userId, d.businessDate);
  const vista = vistaFigures(d.fullName, r, item);
  const result = reconcile({ cash: d.cash, card: d.card }, { cash: vista.cash, card: vista.card });
  const now = new Date();
  if (d.status === "LOCK_PENDING")
    await tx
      .update(cashRequests)
      .set({ status: "CANCELLED", respondedAt: now })
      .where(and(eq(cashRequests.declarationId, d.id), eq(cashRequests.status, "PENDING")));
  // The database locks a record only from Lock pending with its result written (see the KGL01 triggers),
  // so it passes through that state inside this transaction.
  else await tx.update(cashDeclarations).set({ status: "LOCK_PENDING", updatedAt: now }).where(eq(cashDeclarations.id, d.id));
  await tx
    .update(cashReconciliations)
    .set({
      cashDiffPaise: result.cashDiff,
      cardDiffPaise: result.cardDiff,
      overallDiffPaise: result.overall,
      lockedBy: adminId,
      lockedAt: now,
      updatedAt: now,
    })
    .where(and(eq(cashReconciliations.userId, d.userId), eq(cashReconciliations.businessDate, d.businessDate)));
  await tx
    .update(cashDeclarations)
    .set({ status: "LOCKED", version: d.version + 1, updatedAt: now })
    .where(eq(cashDeclarations.id, d.id));
  await tx.insert(cashLockNotices).values({ declarationId: d.id, userId: d.userId, lockedBy: adminId, createdAt: now });
  await dataAudit(
    {
      userId: adminId,
      action: "CASH_LOCKED_BY_ADMIN",
      entityType: "cash_declaration",
      entityId: d.id,
      newValue: {
        staff: d.fullName,
        businessDate: d.businessDate,
        cash: d.cash,
        card: d.card,
        vistaCash: vista.cash,
        vistaCard: vista.card,
        summary: result.summary,
      },
    },
    tx,
  );
  return d.fullName;
}

const SETTING_CHANGED = "The lock setting was just changed in Settings. The page has been refreshed: check and lock again.";

/** The setting the admin's page was showing must still hold, so Lock does what the confirmation said. */
async function assertApproval(shown: boolean) {
  if ((await getCashLockApproval()).enabled !== shown) {
    refresh();
    throw new UserError(SETTING_CHANGED);
  }
}

/** Lock: with staff OK on, sends the final figures to the staff member, whose OK locks the record; with it off, locks now. */
export async function requestCashLock(input: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const session = await assertPermission("cash");
    const v = parsed(lockOneSchema, input);
    await assertApproval(v.approval);
    const name = await withTransaction((tx) => (v.approval ? sendLock(tx, session.userId, v) : lockNow(tx, session.userId, v)));
    refresh();
    return {
      ok: true,
      message: v.approval ? `Lock request sent to ${name}` : `${name ?? "Cash"} locked`,
    };
  });
}

const lockAllSchema = z.object({ items: z.array(lockSchema).min(1).max(200), approval: z.boolean() });

/** "Lock all ready": everyone listed (each must still match the version the admin saw), as requests or locked now. */
export async function requestCashLockAll(input: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const session = await assertPermission("cash");
    const v = parsed(lockAllSchema, input);
    await assertApproval(v.approval);
    const names = await withTransaction(async (tx) => {
      const out: string[] = [];
      for (const item of v.items) {
        const name = v.approval ? await sendLock(tx, session.userId, item) : await lockNow(tx, session.userId, item, { skipLocked: true });
        if (name !== null) out.push(name);
      }
      return out;
    });
    refresh();
    const n = `${names.length} staff member${names.length === 1 ? "" : "s"}`;
    return { ok: true, message: v.approval ? `Lock requests sent to ${n}.` : `Locked the cash of ${n}. Each has been told.` };
  });
}

/** Admin → Settings: must the staff member OK the lock? Logged in the real audit log (it is not test data). */
export async function setCashLockApproval(input: { enabled: boolean }): Promise<ActionResult> {
  return runAction(async () => {
    const session = await assertCashRules();
    const enabled = parsed(z.object({ enabled: z.boolean() }), input).enabled;
    if ((await getCashLockApproval()).enabled === enabled) return { ok: true };
    const value = { enabled, since: new Date().toISOString(), byName: session.fullName };
    await atomic([
      db
        .insert(appSettings)
        .values({ key: CASH_LOCK_APPROVAL_KEY, value, updatedBy: session.userId })
        .onConflictDoUpdate({ target: appSettings.key, set: { value, updatedBy: session.userId, updatedAt: new Date() } }),
      auditStatement({
        userId: session.userId,
        action: "CASH_LOCK_SETTING",
        entityType: "settings",
        entityId: CASH_LOCK_APPROVAL_KEY,
        newValue: { enabled },
      }),
    ]);
    refresh();
    return {
      ok: true,
      message: enabled ? "Staff confirmation before locking: on" : "Staff confirmation before locking: off",
    };
  });
}

/** Withdraws a pending edit or lock request; the record goes back to Submitted. */
export async function cancelCashRequest(input: { requestId: string }): Promise<ActionResult> {
  return runAction(async () => {
    const { cashDeclarations, cashRequests } = await dataTables();
    const session = await assertPermission("cash");
    const requestId = parsed(uuidSchema, input?.requestId);
    await withTransaction(async (tx) => {
      const { req, d } = await lockRequestAndDeclaration(tx, requestId);
      assertNotOwn(session.userId, d.userId);
      if (req.status !== "PENDING") throw new UserError("The staff member already answered this request. Reload the page.");
      const now = new Date();
      await tx.update(cashRequests).set({ status: "CANCELLED", respondedAt: now }).where(eq(cashRequests.id, req.id));
      await tx
        .update(cashDeclarations)
        .set({ status: "SUBMITTED", version: d.version + 1, updatedAt: now })
        .where(eq(cashDeclarations.id, d.id));
      await dataAudit(
        {
          userId: session.userId,
          action: "CASH_REQUEST_CANCELLED",
          entityType: "cash_declaration",
          entityId: d.id,
          newValue: { staff: d.fullName, businessDate: d.businessDate, kind: req.kind },
        },
        tx,
      );
    });
    refresh();
    return { ok: true, message: "Request withdrawn." };
  });
}

/* ------------------------------------------------------------------ */
/* Reopening a closed declaration window                               */
/* ------------------------------------------------------------------ */

const REOPEN_CHOICES = [30, 60, 120, 240] as const;
const reopenSchema = z.object({
  userId: uuidSchema,
  businessDate: z.string(),
  minutes: z
    .number()
    .int()
    .refine((m) => (REOPEN_CHOICES as readonly number[]).includes(m)),
});

/**
 * Lets someone who missed their shift's window declare for a while (from
 * now). Only for today or yesterday, and only before they have declared.
 * While a reopened yesterday is open and not declared, it is the day their
 * cash page shows (see getCashDay).
 */
export async function reopenCash(input: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const { cashDeclarations, cashReopenings } = await dataTables();
    const session = await assertPermission("cash");
    const v = parsed(reopenSchema, input);
    assertNotOwn(session.userId, v.userId);
    const today = getBusinessDate();
    if (!isIsoDate(v.businessDate) || v.businessDate > today || v.businessDate < addDays(today, -1))
      throw new UserError("Cash can be reopened for today or yesterday only.");
    const [[person], [declared], entry] = await Promise.all([
      db.select({ fullName: users.fullName, declaresCash }).from(users).innerJoin(roles, eq(roles.id, users.roleId)).where(eq(users.id, v.userId)),
      db
        .select({ id: cashDeclarations.id })
        .from(cashDeclarations)
        .where(and(eq(cashDeclarations.userId, v.userId), eq(cashDeclarations.businessDate, v.businessDate))),
      getMyShift(v.userId, v.businessDate),
    ]);
    if (!person || (!person.declaresCash && !(await billedInVista(v.userId, v.businessDate))))
      throw new UserError("This person does not declare cash and card.");
    if (declared) throw new UserError(`${person.fullName} has already declared for this day.`);
    if (entry === WEEK_OFF) throw new UserError(`${person.fullName} is on week off that day. Change the roster first.`);
    const until = new Date(Date.now() + v.minutes * 60_000);
    await atomic([
      db
        .insert(cashReopenings)
        .values({ userId: v.userId, businessDate: v.businessDate, until, grantedBy: session.userId })
        .onConflictDoUpdate({
          target: [cashReopenings.userId, cashReopenings.businessDate],
          set: { until, grantedBy: session.userId, updatedAt: new Date() },
        }),
      auditInto(await auditTable(), {
        userId: session.userId,
        action: "CASH_REOPENED",
        entityType: "cash_declaration",
        entityId: v.userId,
        newValue: { staff: person.fullName, businessDate: v.businessDate, until: until.toISOString(), for: formatDuration(v.minutes) },
      }),
    ]);
    refresh();
    return { ok: true, message: `${person.fullName} can declare cash for ${formatDate(v.businessDate)} until ${formatTime(until)}.` };
  });
}
