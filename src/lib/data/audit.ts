import "server-only";
import { and, count, desc, eq, gte, lt, sql } from "drizzle-orm";
import { db } from "@/db";
import { auditLogs, users } from "@/db/schema";

export type AuditRow = {
  id: string;
  username: string | null;
  action: string;
  entityType: string;
  entityId: string | null;
  oldValue: unknown;
  newValue: unknown;
  createdAt: Date;
};

const columns = {
  id: auditLogs.id,
  username: users.username,
  action: auditLogs.action,
  entityType: auditLogs.entityType,
  entityId: auditLogs.entityId,
  oldValue: auditLogs.oldValue,
  newValue: auditLogs.newValue,
  createdAt: auditLogs.createdAt,
};

export const AUDIT_PAGE_SIZE = 50;

/**
 * Paged audit log. Dates are business dates (IST); the range covers whole
 * IST calendar days.
 */
export async function getAuditLogs(opts: {
  from: string;
  to: string;
  action?: string;
  entityType?: string;
  page: number;
}): Promise<{ rows: AuditRow[]; total: number }> {
  const where = and(
    gte(auditLogs.createdAt, sql`((${opts.from}::date)::timestamp AT TIME ZONE 'Asia/Kolkata')`),
    lt(auditLogs.createdAt, sql`((${opts.to}::date + 1)::timestamp AT TIME ZONE 'Asia/Kolkata')`),
    opts.action ? eq(auditLogs.action, opts.action) : undefined,
    opts.entityType ? eq(auditLogs.entityType, opts.entityType) : undefined,
  );
  const [rows, [{ total }]] = await Promise.all([
    db
      .select(columns)
      .from(auditLogs)
      .leftJoin(users, eq(users.id, auditLogs.userId))
      .where(where)
      .orderBy(desc(auditLogs.createdAt))
      .limit(AUDIT_PAGE_SIZE)
      .offset((opts.page - 1) * AUDIT_PAGE_SIZE),
    db.select({ total: count() }).from(auditLogs).where(where),
  ]);
  return { rows, total };
}

/** History of a single record, newest first. */
export async function getEntityHistory(entityType: string, entityId: string): Promise<AuditRow[]> {
  return db
    .select(columns)
    .from(auditLogs)
    .leftJoin(users, eq(users.id, auditLogs.userId))
    .where(and(eq(auditLogs.entityType, entityType), eq(auditLogs.entityId, entityId)))
    .orderBy(desc(auditLogs.createdAt))
    .limit(100);
}
