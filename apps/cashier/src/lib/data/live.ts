import "server-only";
import { sql, type SQL } from "drizzle-orm";
import { atomic, db } from "@kg/db";
import { dataTables } from "@kg/core/test-mode";
import { type DataTables, products, sectionProducts } from "@kg/db/schema";
import { pgArray } from "@/lib/sql-arrays";
import type {
  LiveEntry,
  LiveRow,
  LiveSnapshot,
  LiveStage,
} from "@/lib/live-types";
import type { CountShift } from "@/lib/count-shift";

/** How long a "someone is counting this product" claim lasts without a heartbeat. */
const CLAIM_SECONDS = 60;

type RawRow = Omit<LiveRow, "quantity"> & { quantity: string | null };

/**
 * Everything a counting device needs in ONE query: the day's entry state and
 * the draft rows changed since `since` (all rows when omitted).
 */
export async function getLiveState(
  sectionId: string,
  businessDate: string,
  shift: CountShift,
  stage: LiveStage | null,
  since: string | null,
): Promise<LiveSnapshot> {
  const { stockEntries, countDrafts } = await dataTables();
  const drafts = stage
    ? sql`(
        SELECT coalesce(json_agg(json_build_object(
          'productId', d.product_id,
          'quantity', d.quantity,
          'countedBy', d.counted_by,
          'claimedBy', CASE WHEN d.claimed_until > now() THEN d.claimed_by END,
          'claimDevice', CASE WHEN d.claimed_until > now() THEN d.claim_device END,
          'claimedUntil', CASE WHEN d.claimed_until > now() THEN d.claimed_until END,
          'updatedAt', d.updated_at
        )), '[]'::json)
        FROM ${countDrafts} d
        WHERE d.section_id = ${sectionId} AND d.business_date = ${businessDate} AND d.shift = ${shift} AND d.stage = ${stage}
          ${since ? sql`AND d.updated_at >= ${since}::timestamptz` : sql``}
      )`
    : sql`'[]'::json`;

  const { rows } = await db.execute<{
    now: string;
    entry: LiveEntry | null;
    rows: RawRow[];
  }>(sql`
    SELECT now() AS now,
      (SELECT json_build_object(
          'status', e.status,
          'version', e.updated_at,
          'closed', e.closed_at IS NOT NULL,
          'openingBy', e.opening_staff_name,
          'closingBy', e.closing_staff_name)
        FROM ${stockEntries} e
        WHERE e.section_id = ${sectionId} AND e.business_date = ${businessDate} AND e.shift = ${shift}) AS entry,
      ${drafts} AS rows
  `);
  const row = rows[0];
  return {
    now: new Date(row.now).toISOString(),
    entry: row.entry
      ? { ...row.entry, version: new Date(row.entry.version).toISOString() }
      : null,
    rows: row.rows.map((r) => ({
      ...r,
      quantity: r.quantity === null ? null : Number(r.quantity),
      claimedUntil: r.claimedUntil
        ? new Date(r.claimedUntil).toISOString()
        : null,
      updatedAt: new Date(r.updatedAt).toISOString(),
    })),
  };
}

/**
 * Draft rows may only be written while that stage is open, and only for
 * products that belong to it: opening (optional) — before anything is
 * submitted, for products active in the section; closing — before anything is
 * submitted (closing without an opening), for products active in the section,
 * or after the opening, for the day's counted products, never above the
 * available stock.
 */
function allowed(
  { stockEntries, stockEntryItems }: Pick<DataTables, "stockEntries" | "stockEntryItems">,
  sectionId: string,
  businessDate: string,
  shift: CountShift,
  stage: LiveStage,
  productId: SQL,
  quantity: SQL | null,
): SQL {
  const beforeAnything = sql`NOT EXISTS (SELECT 1 FROM ${stockEntries} e WHERE e.section_id = ${sectionId} AND e.business_date = ${businessDate} AND e.shift = ${shift})
      AND EXISTS (SELECT 1 FROM ${sectionProducts} sp JOIN ${products} p ON p.id = sp.product_id
                  WHERE sp.section_id = ${sectionId} AND sp.product_id = ${productId} AND sp.is_active AND p.is_active)`;
  if (stage === "OPENING") return beforeAnything;
  return sql`((${beforeAnything}) OR EXISTS (SELECT 1 FROM ${stockEntries} e JOIN ${stockEntryItems} i ON i.stock_entry_id = e.id
                WHERE e.section_id = ${sectionId} AND e.business_date = ${businessDate} AND e.shift = ${shift} AND e.status = 'OPENING_COMPLETED'
                  AND i.product_id = ${productId}
                  ${quantity ? sql`AND (${quantity} IS NULL OR i.opening_quantity IS NULL OR ${quantity} <= i.opening_quantity + i.adjustment_quantity)` : sql``}))`;
}

export type LiveWrite = {
  sectionId: string;
  businessDate: string;
  shift: CountShift;
  stage: LiveStage;
  staffName: string | null;
  device: string;
  /** productId → DB quantity string, or null to clear. */
  changes: { productId: string; quantity: string | null }[];
  /** Product this device is counting now; null releases; undefined leaves claims alone. */
  claim?: string | null;
};

/** Applies counts and claim changes in one round trip (one transaction). */
export async function writeLive(
  w: LiveWrite,
): Promise<{ conflict: LiveRow | null }> {
  const tables = await dataTables();
  const { countDrafts } = tables;
  const { sectionId, businessDate, shift, stage, staffName, device } = w;
  const statements = [];

  if (w.changes.length) {
    const ids = pgArray(
      w.changes.map((c) => c.productId),
      "uuid",
    );
    const qty = pgArray(
      w.changes.map((c) => c.quantity ?? "NULL"),
      "numeric",
    );
    statements.push(
      db.execute(sql`
        INSERT INTO ${countDrafts} (section_id, business_date, shift, stage, product_id, quantity, counted_by, updated_at)
        SELECT ${sectionId}::uuid, ${businessDate}::date, ${shift}::shift, ${stage}::count_stage, v.pid, v.q, CASE WHEN v.q IS NULL THEN NULL ELSE ${staffName} END, now()
        FROM unnest(${ids}, ${qty}) AS v(pid, q)
        WHERE ${allowed(tables, sectionId, businessDate, shift, stage, sql`v.pid`, sql`v.q`)}
        ON CONFLICT (section_id, business_date, shift, stage, product_id) DO UPDATE
          SET quantity = excluded.quantity, counted_by = excluded.counted_by, updated_at = now()
      `),
    );
  }

  if (w.claim !== undefined) {
    // Release this device's other claims.
    statements.push(
      db.execute(sql`
        UPDATE ${countDrafts}
        SET claimed_by = NULL, claim_device = NULL, claimed_until = NULL, updated_at = now()
        WHERE section_id = ${sectionId} AND business_date = ${businessDate} AND shift = ${shift} AND stage = ${stage}
          AND claim_device = ${device}::uuid ${w.claim ? sql`AND product_id <> ${w.claim}::uuid` : sql``}
      `),
    );
    if (w.claim) {
      // Claim (or refresh) — never steal a live claim held by another device.
      statements.push(
        db.execute(sql`
          INSERT INTO ${countDrafts} (section_id, business_date, shift, stage, product_id, claimed_by, claim_device, claimed_until, updated_at)
          SELECT ${sectionId}::uuid, ${businessDate}::date, ${shift}::shift, ${stage}::count_stage, ${w.claim}::uuid, ${staffName}, ${device}::uuid,
                 now() + make_interval(secs => ${CLAIM_SECONDS}), now()
          WHERE ${allowed(tables, sectionId, businessDate, shift, stage, sql`${w.claim}::uuid`, null)}
          ON CONFLICT (section_id, business_date, shift, stage, product_id) DO UPDATE
            SET claimed_by = excluded.claimed_by, claim_device = excluded.claim_device,
                claimed_until = excluded.claimed_until, updated_at = now()
            WHERE ${countDrafts}.claim_device IS NULL OR ${countDrafts}.claim_device = excluded.claim_device
               OR ${countDrafts}.claimed_until < now()
        `),
      );
      // Read back the product's claim (same transaction) to report a conflict at once.
      statements.push(
        db.execute(sql`
          SELECT product_id AS "productId", quantity, counted_by AS "countedBy", claimed_by AS "claimedBy",
                 claim_device AS "claimDevice", claimed_until AS "claimedUntil", updated_at AS "updatedAt"
          FROM ${countDrafts}
          WHERE section_id = ${sectionId} AND business_date = ${businessDate} AND shift = ${shift} AND stage = ${stage}
            AND product_id = ${w.claim}::uuid
        `),
      );
    }
  }

  if (statements.length === 0) return { conflict: null };
  const results: unknown[] =
    statements.length === 1
      ? [await statements[0]]
      : await atomic(statements as Parameters<typeof atomic>[0]);
  if (!w.claim) return { conflict: null };

  const last = results[results.length - 1] as { rows?: unknown[] } | unknown[];
  const row = (Array.isArray(last) ? last[0] : last.rows?.[0]) as
    | (Omit<LiveRow, "quantity" | "claimedUntil" | "updatedAt"> & {
        quantity: string | null;
        claimedUntil: string | Date | null;
        updatedAt: string | Date;
      })
    | undefined;
  if (
    !row ||
    row.claimDevice === device ||
    !row.claimedUntil ||
    new Date(row.claimedUntil) <= new Date()
  ) {
    return { conflict: null };
  }
  return {
    conflict: {
      ...row,
      quantity: row.quantity === null ? null : Number(row.quantity),
      claimedUntil: new Date(row.claimedUntil).toISOString(),
      updatedAt: new Date(row.updatedAt).toISOString(),
    },
  };
}
