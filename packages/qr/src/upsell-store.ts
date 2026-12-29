import "server-only";
import { aliasedTable, and, asc, eq, isNull, or } from "drizzle-orm";
import { db } from "@kg/db";
import { qrCategories, qrMenuItems, qrMenuItemSizes, qrUpsells } from "@kg/db/schema";
import { type GuestUpsell, type UpsellAction, type UpsellStrategy, UPSELL_ACTIONS, UPSELL_STRATEGY_KEYS } from "./upsell";

/**
 * The upsell rules the guest page uses: active ones whose two items (and sizes, when a rule names one)
 * are on the menu now. Sold-out targets stay in: the page leaves them out by itself, and a target back
 * in stock shows again without a reload of the rules.
 */
export async function guestUpsells(): Promise<GuestUpsell[]> {
  const source = aliasedTable(qrMenuItems, "source");
  const target = aliasedTable(qrMenuItems, "target");
  const sourceCategory = aliasedTable(qrCategories, "source_category");
  const targetCategory = aliasedTable(qrCategories, "target_category");
  const sourceSize = aliasedTable(qrMenuItemSizes, "source_size");
  const targetSize = aliasedTable(qrMenuItemSizes, "target_size");
  const rows = await db
    .select({
      id: qrUpsells.id,
      strategy: qrUpsells.strategy,
      sourceItemId: qrUpsells.sourceItemId,
      sourceSizeId: qrUpsells.sourceSizeId,
      targetItemId: qrUpsells.targetItemId,
      targetSizeId: qrUpsells.targetSizeId,
      action: qrUpsells.action,
      headline: qrUpsells.headline,
    })
    .from(qrUpsells)
    .innerJoin(source, eq(source.id, qrUpsells.sourceItemId))
    .innerJoin(sourceCategory, eq(sourceCategory.id, source.categoryId))
    .innerJoin(target, eq(target.id, qrUpsells.targetItemId))
    .innerJoin(targetCategory, eq(targetCategory.id, target.categoryId))
    .leftJoin(sourceSize, eq(sourceSize.id, qrUpsells.sourceSizeId))
    .leftJoin(targetSize, eq(targetSize.id, qrUpsells.targetSizeId))
    .where(
      and(
        eq(qrUpsells.isActive, true),
        eq(source.isActive, true),
        eq(target.isActive, true),
        eq(sourceCategory.isActive, true),
        eq(targetCategory.isActive, true),
        or(isNull(qrUpsells.sourceSizeId), eq(sourceSize.isActive, true)),
        or(isNull(qrUpsells.targetSizeId), eq(targetSize.isActive, true)),
      ),
    )
    .orderBy(asc(qrUpsells.priority), asc(qrUpsells.createdAt));
  return rows
    .filter((r) => UPSELL_STRATEGY_KEYS.includes(r.strategy as UpsellStrategy) && (UPSELL_ACTIONS as readonly string[]).includes(r.action))
    .map((r) => ({
      id: r.id,
      strategy: r.strategy as UpsellStrategy,
      from: { itemId: r.sourceItemId, sizeId: r.sourceSizeId },
      to: { itemId: r.targetItemId, sizeId: r.targetSizeId },
      action: r.action as UpsellAction,
      headline: r.headline,
    }));
}
