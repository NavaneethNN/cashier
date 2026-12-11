"use server";

import { randomUUID } from "node:crypto";
import { and, eq, ne, sql } from "drizzle-orm";
import { refresh, updateTag } from "next/cache";
import { z } from "zod";
import { atomic, db } from "@/db";
import { staffShifts, workShifts } from "@/db/schema";
import { type ActionResult, runAction, UserError } from "@/lib/action";
import { auditStatement } from "@/lib/audit";
import { assertAdmin } from "@/lib/auth/dal";
import { SHIFTS_TAG } from "@/lib/data/shifts";
import { closeRule, MAX_CLOSE_MINUTES, parseClock, SHIFT_COLOR_IDS, SHIFT_IDS, shiftHours, shiftInfo, type Shift } from "@/lib/shifts";
import { fieldErrorsOf } from "@/lib/validation";

/*
 * Admin → Shifts: the shifts the roster offers. A shift that is on any
 * roster day can be archived (no longer offered) but not deleted, so past
 * rosters keep their names and hours.
 */

const closeMinutes = z.number().int().min(0, "Pick a time").max(MAX_CLOSE_MINUTES, "At most 24 hours").nullable();
const shiftSchema = z
  .object({
    id: z.string().max(40).optional(),
    name: z.string().trim().min(1, "Enter a name").max(40, "At most 40 characters"),
    shortName: z.string().trim().min(1, "Enter a tag").max(6, "At most 6 characters"),
    start: z.string(),
    end: z.string(),
    worksAs: z.enum(SHIFT_IDS as [Shift, ...Shift[]], { message: "Pick one" }),
    color: z.enum(SHIFT_COLOR_IDS as [string, ...string[]], { message: "Pick a colour" }),
    cashCloseMinutes: closeMinutes,
    stockCloseMinutes: closeMinutes,
  })
  .superRefine((v, ctx) => {
    const start = parseClock(v.start);
    const end = parseClock(v.end);
    if (start === null) ctx.addIssue({ code: "custom", path: ["start"], message: "Enter a start time" });
    if (end === null) ctx.addIssue({ code: "custom", path: ["end"], message: "Enter an end time" });
    if (start !== null && start === end) ctx.addIssue({ code: "custom", path: ["end"], message: "The shift must end at a different time" });
  });
export type ShiftInput = z.input<typeof shiftSchema>;

type Row = typeof workShifts.$inferSelect;

/** One line for the audit log. */
const describe = (r: Pick<Row, "name" | "startMinute" | "endMinute" | "worksAs" | "cashCloseMinutes" | "stockCloseMinutes" | "isActive">) =>
  [
    `${r.name} ${shiftHours(r)}`,
    `works as ${shiftInfo(r.worksAs as Shift)?.label ?? r.worksAs}`,
    `cash closes ${closeRule(r.cashCloseMinutes, "at the end of the day")}`,
    `stock closes ${closeRule(r.stockCloseMinutes, "never")}`,
    r.isActive ? "" : "archived",
  ]
    .filter(Boolean)
    .join(" · ");

function parse(input: unknown) {
  const r = shiftSchema.safeParse(input);
  if (!r.success) throw new UserError("Please correct the highlighted fields.", fieldErrorsOf(r.error));
  return { ...r.data, startMinute: parseClock(r.data.start)!, endMinute: parseClock(r.data.end)! };
}

async function nameTaken(name: string, exceptId?: string) {
  const [row] = await db
    .select({ id: workShifts.id })
    .from(workShifts)
    .where(and(sql`lower(${workShifts.name}) = lower(${name})`, exceptId ? ne(workShifts.id, exceptId) : undefined));
  return Boolean(row);
}

async function find(id: string): Promise<Row> {
  const [row] = await db.select().from(workShifts).where(eq(workShifts.id, id));
  if (!row) throw new UserError("This shift no longer exists. Reload the page.");
  return row;
}

const done = (message: string): ActionResult => {
  updateTag(SHIFTS_TAG);
  refresh();
  return { ok: true, message };
};

/** Adds a shift, or saves changes to one (they apply to every day it is on the roster, today included). */
export async function saveShift(input: ShiftInput): Promise<ActionResult> {
  return runAction(async () => {
    const session = await assertAdmin();
    const v = parse(input);
    if (await nameTaken(v.name, v.id)) throw new UserError("A shift with this name already exists.", { name: "Name already in use" });
    const values = {
      name: v.name,
      shortName: v.shortName,
      startMinute: v.startMinute,
      endMinute: v.endMinute,
      worksAs: v.worksAs,
      color: v.color,
      cashCloseMinutes: v.cashCloseMinutes,
      stockCloseMinutes: v.stockCloseMinutes,
    };
    if (!v.id) {
      const id = `S_${randomUUID().replaceAll("-", "").slice(0, 10).toUpperCase()}`;
      await atomic([
        db.insert(workShifts).values({ id, ...values }),
        auditStatement({
          userId: session.userId,
          action: "SHIFT_CREATED",
          entityType: "work_shift",
          entityId: id,
          newValue: { name: v.name, hours: shiftHours(v), summary: describe({ ...values, isActive: true }) },
        }),
      ]);
      return done(`${v.name} shift added.`);
    }
    const before = await find(v.id);
    const after = { ...before, ...values };
    if (describe(before) === describe(after) && before.shortName === v.shortName && before.color === v.color) throw new UserError("Nothing changed.");
    await atomic([
      db.update(workShifts).set(values).where(eq(workShifts.id, v.id)),
      auditStatement({
        userId: session.userId,
        action: "SHIFT_UPDATED",
        entityType: "work_shift",
        entityId: v.id,
        oldValue: { name: before.name, shortName: before.shortName, color: before.color, summary: describe(before) },
        newValue: { name: v.name, shortName: v.shortName, color: v.color, summary: describe(after) },
      }),
    ]);
    return done(`${v.name} shift saved.`);
  });
}

const idSchema = z.object({ id: z.string().min(1).max(40) });

/** Archives a shift (no longer offered on the roster; days it is already on keep it), or brings it back. */
export async function setShiftActive(input: { id: string; active: boolean }): Promise<ActionResult> {
  return runAction(async () => {
    const session = await assertAdmin();
    const { id } = idSchema.parse(input);
    const active = input?.active === true;
    const row = await find(id);
    if (row.isActive === active) return done(active ? "Already in use." : "Already archived.");
    if (!active) {
      const [{ n }] = await db
        .select({ n: sql<number>`count(*)::int` })
        .from(workShifts)
        .where(and(eq(workShifts.isActive, true), ne(workShifts.id, id)));
      if (n === 0) throw new UserError("Keep at least one shift in use: add another shift first.");
    }
    await atomic([
      db.update(workShifts).set({ isActive: active }).where(eq(workShifts.id, id)),
      auditStatement({
        userId: session.userId,
        action: active ? "SHIFT_RESTORED" : "SHIFT_ARCHIVED",
        entityType: "work_shift",
        entityId: id,
        newValue: { name: row.name, hours: shiftHours(row) },
      }),
    ]);
    return done(active ? `${row.name} is offered on the roster again.` : `${row.name} archived: it is no longer offered on the roster.`);
  });
}

/** Deletes a shift that has never been on the roster (the database refuses otherwise). */
export async function deleteShift(input: { id: string }): Promise<ActionResult> {
  return runAction(async () => {
    const session = await assertAdmin();
    const { id } = idSchema.parse(input);
    const row = await find(id);
    const [used] = await db.select({ d: staffShifts.businessDate }).from(staffShifts).where(eq(staffShifts.shift, id)).limit(1);
    if (used) throw new UserError(`${row.name} is on the roster, so it can only be archived.`);
    const [{ n }] = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(workShifts)
      .where(and(eq(workShifts.isActive, true), ne(workShifts.id, id)));
    if (row.isActive && n === 0) throw new UserError("Keep at least one shift in use: add another shift first.");
    await atomic([
      db.delete(workShifts).where(eq(workShifts.id, id)),
      auditStatement({
        userId: session.userId,
        action: "SHIFT_DELETED",
        entityType: "work_shift",
        entityId: id,
        oldValue: { name: row.name, hours: shiftHours(row), summary: describe(row) },
      }),
    ]);
    return done(`${row.name} deleted.`);
  });
}
