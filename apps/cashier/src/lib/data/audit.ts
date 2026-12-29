import "server-only";
import { and, count, desc, eq, gte, inArray, lt, ne, or, sql, type SQL } from "drizzle-orm";
import { db } from "@kg/db";
import { type DataTables, REAL_TABLES, TEST_TABLES, users } from "@kg/db/schema";
import type { AuditRule } from "@/lib/audit-areas";
import { dataTables } from "@kg/core/test-mode";
import { BUSINESS_DAY_START_HOUR, BUSINESS_TIMEZONE } from "@kg/core/dates";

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

const columnsOf = (auditLogs: DataTables["auditLogs"]) => ({
  id: auditLogs.id,
  /** "Name (1234)" for staff, the name alone for the admin. */
  username: sql<string | null>`${users.fullName} || CASE WHEN ${users.role} = 'ADMIN' THEN '' ELSE ' (' || ${users.username} || ')' END`,
  action: auditLogs.action,
  entityType: auditLogs.entityType,
  entityId: auditLogs.entityId,
  oldValue: auditLogs.oldValue,
  newValue: auditLogs.newValue,
  createdAt: auditLogs.createdAt,
});

export const AUDIT_PAGE_SIZE = 50;

/**
 * Paged audit log. Dates are business dates (IST); the range covers whole
 * business days (from the day-start hour IST to the same hour the next day). `rules` are the
 * entries this person may see (auditRules); `actions` lists what the filter can pick in that range.
 */
export async function getAuditLogs(opts: {
  from: string;
  to: string;
  action?: string;
  entityType?: string;
  rules: AuditRule[];
  page: number;
  /** The real log (default) or test mode's log. */
  log?: "real" | "test";
}): Promise<{ rows: AuditRow[]; total: number; actions: string[] }> {
  if (opts.rules.length === 0) return { rows: [], total: 0, actions: [] };
  const auditLogs = (opts.log === "test" ? TEST_TABLES : REAL_TABLES).auditLogs;
  const allowed = and(
    // Business days run from BUSINESS_DAY_START_HOUR (IST) to the same hour the next day,
    // so late-night activity shows under the day it belongs to.
    gte(
      auditLogs.createdAt,
      sql`(((${opts.from}::date)::timestamp + make_interval(hours => ${BUSINESS_DAY_START_HOUR}::int)) AT TIME ZONE ${BUSINESS_TIMEZONE}::text)`,
    ),
    lt(
      auditLogs.createdAt,
      sql`(((${opts.to}::date + 1)::timestamp + make_interval(hours => ${BUSINESS_DAY_START_HOUR}::int)) AT TIME ZONE ${BUSINESS_TIMEZONE}::text)`,
    ),
    or(
      ...opts.rules.map((r): SQL | undefined =>
        and(
          eq(auditLogs.entityType, r.entity),
          r.ids && inArray(auditLogs.entityId, [...r.ids]),
          r.notIds && sql`coalesce(${auditLogs.entityId}, '') not in ${[...r.notIds]}`,
          r.action === undefined ? undefined : eq(auditLogs.action, r.action),
          r.notAction === undefined ? undefined : ne(auditLogs.action, r.notAction),
        ),
      ),
    ),
    opts.entityType ? eq(auditLogs.entityType, opts.entityType) : undefined,
  );
  const where = and(allowed, opts.action ? eq(auditLogs.action, opts.action) : undefined);
  const [rows, [{ total }], actions] = await Promise.all([
    db
      .select(columnsOf(auditLogs))
      .from(auditLogs)
      .leftJoin(users, eq(users.id, auditLogs.userId))
      .where(where)
      .orderBy(desc(auditLogs.createdAt))
      .limit(AUDIT_PAGE_SIZE)
      .offset((opts.page - 1) * AUDIT_PAGE_SIZE),
    db.select({ total: count() }).from(auditLogs).where(where),
    db.selectDistinct({ action: auditLogs.action }).from(auditLogs).where(allowed),
  ]);
  return { rows, total, actions: actions.map((a) => a.action) };
}

/** History of a single record, newest first. */
export async function getEntityHistory(entityType: string, entityId: string): Promise<AuditRow[]> {
  const { auditLogs } = await dataTables();
  return db
    .select(columnsOf(auditLogs))
    .from(auditLogs)
    .leftJoin(users, eq(users.id, auditLogs.userId))
    .where(and(eq(auditLogs.entityType, entityType), eq(auditLogs.entityId, entityId)))
    .orderBy(desc(auditLogs.createdAt))
    .limit(100);
}
