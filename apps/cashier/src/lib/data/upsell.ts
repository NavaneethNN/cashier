import "server-only";
import { asc } from "drizzle-orm";
import { db } from "@kg/db";
import { qrUpsells } from "@kg/db/schema";
import type { UpsellAction, UpsellStrategy } from "@kg/qr/upsell";

/* Admin → Upsell reads. */

export type UpsellRule = {
  id: string;
  strategy: UpsellStrategy;
  sourceItemId: string;
  sourceSizeId: string | null;
  targetItemId: string;
  targetSizeId: string | null;
  action: UpsellAction;
  headline: string | null;
  isActive: boolean;
  priority: number;
};

/** Every rule, paused ones too, oldest first within a strategy. */
export async function getUpsellRules(): Promise<UpsellRule[]> {
  const rows = await db.select().from(qrUpsells).orderBy(asc(qrUpsells.strategy), asc(qrUpsells.priority), asc(qrUpsells.createdAt));
  return rows.map((r) => ({
    id: r.id,
    strategy: r.strategy as UpsellStrategy,
    sourceItemId: r.sourceItemId,
    sourceSizeId: r.sourceSizeId,
    targetItemId: r.targetItemId,
    targetSizeId: r.targetSizeId,
    action: r.action as UpsellAction,
    headline: r.headline,
    isActive: r.isActive,
    priority: r.priority,
  }));
}
