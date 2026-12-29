import "server-only";
import { and, asc, eq, gt, inArray, isNull, sql } from "drizzle-orm";
import { db, withTransaction } from "@kg/db";
import type { DataTables } from "@kg/db/schema";
import { auditTable } from "@kg/core/audit";
import { BUSINESS_DAY_START_HOUR } from "@kg/core/dates";
import { dataTables } from "@kg/core/test-mode";
import { type BatchMode, type BatchRun, cleanRun, INTERVAL_MINUTES, nextDayStart } from "./batches";

/*
 * Interval Mode and timer mode, as stored (rules in ./batches.ts). Runs are day-to-day data: test
 * mode's go to its own tables, with its orders.
 */

/** Runs are looked back on this far: longer than a business day, so a whole day's groups are there. */
const LOOK_BACK = sql`interval '26 hours'`;

const runColumns = (t: DataTables) => ({
  id: t.qrBatchRuns.id,
  sectionId: t.qrBatchRuns.sectionId,
  mode: t.qrBatchRuns.mode,
  minutes: t.qrBatchRuns.minutes,
  startedAt: t.qrBatchRuns.startedAt,
  endsAt: t.qrBatchRuns.endsAt,
  stoppedAt: t.qrBatchRuns.stoppedAt,
});

/** Every section's runs of about the last day, oldest first, and the database's clock now. */
export async function recentRuns(tables?: DataTables): Promise<{ runs: BatchRun[]; now: Date }> {
  const t = tables ?? (await dataTables());
  const [rows, [clock]] = await Promise.all([
    db
      .select(runColumns(t))
      .from(t.qrBatchRuns)
      .where(gt(t.qrBatchRuns.startedAt, sql`now() - ${LOOK_BACK}`))
      .orderBy(asc(t.qrBatchRuns.startedAt)),
    db.execute<{ now: string }>(sql`select now()::text as now`).then((r) => r.rows),
  ]);
  const now = clock?.now ? new Date(clock.now) : new Date();
  return { runs: rows.map(cleanRun).filter((r): r is BatchRun => r !== null), now: Number.isNaN(now.getTime()) ? new Date() : now };
}

/** One run, if it is still in the last day's runs. */
export async function getRun(id: string): Promise<BatchRun | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const t = await dataTables();
  const [row] = await db
    .select(runColumns(t))
    .from(t.qrBatchRuns)
    .where(and(eq(t.qrBatchRuns.id, id), gt(t.qrBatchRuns.startedAt, sql`now() - ${LOOK_BACK}`)));
  return row ? cleanRun(row) : null;
}

/** A short stamp of the runs, for the screens' "anything new?" check. */
export function runsStamp(t: DataTables) {
  return sql<string>`(select coalesce(max(greatest(${t.qrBatchRuns.startedAt}, coalesce(${t.qrBatchRuns.stoppedAt}, ${t.qrBatchRuns.startedAt})))::text, '-') || '/' || count(*) || '/' || (select count(*) from ${t.qrBatchPrints}) from ${t.qrBatchRuns} where ${t.qrBatchRuns.startedAt} > now() - ${LOOK_BACK})`;
}

type Who = { userId: string };

/**
 * Turns a mode on for a section: Interval Mode for `INTERVAL_MINUTES`, or timer mode with groups of
 * `minutes` until the next business day starts. A run still on for the section is turned off first
 * (its groups stay as they are). Times come from the database's clock, the same one orders get.
 */
export async function startRun(sectionId: string, mode: BatchMode, minutes: number, who: Who): Promise<BatchRun> {
  const [t, log] = await Promise.all([dataTables(), auditTable()]);
  return withTransaction(async (tx) => {
    // One at a time per section, so two taps don't both start one.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`qr-batch:${sectionId}`}))`);
    const [{ now: nowText }] = (await tx.execute<{ now: string }>(sql`select now()::text as now`)).rows as [{ now: string }];
    const now = new Date(nowText);
    const ends = mode === "interval" ? new Date(now.getTime() + INTERVAL_MINUTES * 60_000) : nextDayStart(now, BUSINESS_DAY_START_HOUR);
    const stopped = await tx
      .update(t.qrBatchRuns)
      .set({ stoppedAt: sql`least(now(), ${t.qrBatchRuns.endsAt})`, stoppedBy: who.userId })
      .where(and(eq(t.qrBatchRuns.sectionId, sectionId), isNull(t.qrBatchRuns.stoppedAt)))
      .returning({ id: t.qrBatchRuns.id, mode: t.qrBatchRuns.mode, endsAt: t.qrBatchRuns.endsAt });
    const [row] = await tx
      .insert(t.qrBatchRuns)
      .values({ sectionId, mode, minutes: mode === "interval" ? INTERVAL_MINUTES : minutes, startedAt: sql`now()`, endsAt: ends, startedBy: who.userId })
      .returning(runColumns(t));
    const replaced = stopped.filter((s) => s.endsAt.getTime() > now.getTime());
    await tx.insert(log).values({
      userId: who.userId,
      action: "QR_BATCH_STARTED",
      entityType: "qr_order",
      entityId: row!.id,
      oldValue: replaced.length ? { stopped: replaced.map((s) => s.mode) } : null,
      newValue: { sectionId, mode, minutes: row!.minutes, endsAt: ends.toISOString() },
    });
    return cleanRun(row!)!;
  });
}

/** Turns the section's mode off now. False if nothing was on. */
export async function stopRun(sectionId: string, who: Who): Promise<boolean> {
  const [t, log] = await Promise.all([dataTables(), auditTable()]);
  return withTransaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`qr-batch:${sectionId}`}))`);
    const rows = await tx
      .update(t.qrBatchRuns)
      .set({ stoppedAt: sql`now()`, stoppedBy: who.userId })
      .where(and(eq(t.qrBatchRuns.sectionId, sectionId), isNull(t.qrBatchRuns.stoppedAt), gt(t.qrBatchRuns.endsAt, sql`now()`)))
      .returning({ id: t.qrBatchRuns.id, mode: t.qrBatchRuns.mode, startedAt: t.qrBatchRuns.startedAt });
    // Runs that ended by themselves count as stopped then, so the next start has nothing to close.
    await tx
      .update(t.qrBatchRuns)
      .set({ stoppedAt: t.qrBatchRuns.endsAt })
      .where(and(eq(t.qrBatchRuns.sectionId, sectionId), isNull(t.qrBatchRuns.stoppedAt), sql`${t.qrBatchRuns.endsAt} <= now()`));
    if (rows.length === 0) return false;
    await tx.insert(log).values(
      rows.map((r) => ({
        userId: who.userId,
        action: "QR_BATCH_STOPPED" as const,
        entityType: "qr_order" as const,
        entityId: r.id,
        newValue: { sectionId, mode: r.mode },
      })),
    );
    return true;
  });
}

/**
 * Before a group's KOTs print. `once` (automatic printing): true only the first time, so of all
 * the open screens one prints it. Otherwise (a tap) it always prints.
 */
export async function claimBatchPrint(runId: string, windowNo: number, userId: string, once: boolean): Promise<boolean> {
  const t = await dataTables();
  const p = t.qrBatchPrints;
  const insert = db.insert(p).values({ runId, windowNo, printedBy: userId });
  const rows = once
    ? await insert.onConflictDoNothing().returning({ runId: p.runId })
    : await insert.onConflictDoUpdate({ target: [p.runId, p.windowNo], set: { printedAt: new Date(), printedBy: userId } }).returning({ runId: p.runId });
  return rows.length > 0;
}

/** The groups of these runs whose KOTs printed, as `runId:no`. */
export async function printedWindows(runIds: readonly string[]): Promise<Set<string>> {
  if (runIds.length === 0) return new Set();
  const t = await dataTables();
  const rows = await db
    .select({ runId: t.qrBatchPrints.runId, windowNo: t.qrBatchPrints.windowNo })
    .from(t.qrBatchPrints)
    .where(inArray(t.qrBatchPrints.runId, [...runIds]));
  return new Set(rows.map((r) => `${r.runId}:${r.windowNo}`));
}
