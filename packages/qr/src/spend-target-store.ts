import "server-only";
import { and, asc, eq, isNull, or } from "drizzle-orm";
import { db } from "@kg/db";
import type { DataTables } from "@kg/db/schema";
import { getBusinessDate } from "@kg/core/dates";
import type { GuestSpendTarget } from "./spend-target";

/*
 * Spend targets kept on the server (rules in ./spend-target.ts; a guest asks in ./spend-target-ask.ts).
 * Checkout (./orders.ts checkCheckout) takes the money off only for a kept target that is theirs.
 */

export const DEVICE = /^[\w-]{16,64}$/;
export const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** Which show (or day) a target is for. */
export const targetScope = (showId: string | null) => (showId ? `show:${showId}` : `day:${getBusinessDate()}`);

type Row = DataTables["qrSpendTargets"]["$inferSelect"];
export const asGuest = (r: Row): GuestSpendTarget => ({
  id: r.id,
  targetPaise: Number(r.targetPaise),
  rewardPaise: Number(r.rewardPaise),
  used: r.orderId !== null,
});

/** The target this phone, or this seat, already has for the show (oldest first). */
export async function keptTarget(t: DataTables, where: { screenId: string; scope: string; device: string; seat: string | null }): Promise<Row | undefined> {
  const s = t.qrSpendTargets;
  const whose = where.seat ? or(eq(s.device, where.device), eq(s.seat, where.seat)) : eq(s.device, where.device);
  return (
    await db
      .select()
      .from(s)
      .where(and(eq(s.screenId, where.screenId), eq(s.scope, where.scope), whose))
      .orderBy(asc(s.createdAt))
      .limit(1)
  )[0];
}

/** A target that can take money off this checkout: kept for this screen and show, this phone or seat, and not used yet. */
export async function usableTarget(
  t: DataTables,
  id: string,
  where: { screenId: string; scope: string; device: string | null; seat: string | null },
): Promise<{ id: string; targetPaise: number; rewardPaise: number } | null> {
  if (!UUID.test(id)) return null;
  const s = t.qrSpendTargets;
  const [row] = await db
    .select()
    .from(s)
    .where(and(eq(s.id, id), eq(s.screenId, where.screenId), eq(s.scope, where.scope), isNull(s.orderId)));
  if (!row) return null;
  const theirs = (where.device !== null && row.device === where.device) || (where.seat !== null && row.seat === where.seat);
  return theirs ? { id: row.id, targetPaise: Number(row.targetPaise), rewardPaise: Number(row.rewardPaise) } : null;
}
