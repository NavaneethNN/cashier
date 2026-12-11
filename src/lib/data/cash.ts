import "server-only";
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { cashDeclarationDenominations, cashDeclarations, cashReconciliations, cashRequests, users } from "@/db/schema";
import { type CashStatus, fullCounts } from "@/lib/cash";
import { type Shift, WEEK_OFF } from "@/lib/shifts";
import { getRoster } from "./allocation";

export type Figures = { counts: Record<number, number>; card: number };
export type EditChanges = { before: Figures; after: Figures };

/** A request the staff member must answer, exactly as they are shown it. */
export type CashRequestView = {
  id: string;
  kind: "EDIT" | "LOCK";
  cash: number;
  card: number;
  expectedCash: number;
  expectedCard: number;
  changes: EditChanges | null;
  requestedAt: Date;
};

export type DeclarationView = {
  id: string;
  userId: string;
  businessDate: string;
  status: CashStatus;
  cash: number;
  card: number;
  counts: Record<number, number>;
  submittedAt: Date;
  version: number;
  pending: CashRequestView | null;
};

export type ReconView = {
  expectedCash: number | null;
  expectedCard: number | null;
  updatedAt: Date;
  cashDiff: number | null;
  cardDiff: number | null;
  overall: number | null;
  lockedAt: Date | null;
};

/** JSON keys are strings: { "50000": 3 } → { 50000: 3 }. */
function figuresOf(raw: unknown): Figures {
  const f = (raw ?? {}) as { counts?: Record<string, number>; card?: number };
  return {
    counts: fullCounts(Object.entries(f.counts ?? {}).map(([d, count]) => ({ denomination: Number(d), count: Number(count) }))),
    card: Number(f.card ?? 0),
  };
}

function changesOf(raw: unknown): EditChanges | null {
  if (!raw || typeof raw !== "object") return null;
  const c = raw as { before?: unknown; after?: unknown };
  return { before: figuresOf(c.before), after: figuresOf(c.after) };
}

async function load(where: ReturnType<typeof and>, order: "asc" | "desc" = "desc"): Promise<DeclarationView[]> {
  const rows = await db
    .select()
    .from(cashDeclarations)
    .where(where)
    .orderBy(order === "desc" ? desc(cashDeclarations.businessDate) : asc(cashDeclarations.businessDate));
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.id);
  const [lines, pending] = await Promise.all([
    db.select().from(cashDeclarationDenominations).where(inArray(cashDeclarationDenominations.declarationId, ids)),
    db
      .select()
      .from(cashRequests)
      .where(and(inArray(cashRequests.declarationId, ids), eq(cashRequests.status, "PENDING"))),
  ]);
  return rows.map((r) => {
    const req = pending.find((p) => p.declarationId === r.id);
    return {
      id: r.id,
      userId: r.userId,
      businessDate: r.businessDate,
      status: r.status,
      cash: r.cashTotalPaise,
      card: r.cardTotalPaise,
      counts: fullCounts(
        lines.filter((l) => l.declarationId === r.id).map((l) => ({ denomination: l.denominationPaise, count: l.count })),
      ),
      submittedAt: r.submittedAt,
      version: r.version,
      pending: req
        ? {
            id: req.id,
            kind: req.kind as "EDIT" | "LOCK",
            cash: req.cashPaise,
            card: req.cardPaise,
            expectedCash: req.expectedCashPaise,
            expectedCard: req.expectedCardPaise,
            changes: changesOf(req.changes),
            requestedAt: req.requestedAt,
          }
        : null,
    };
  });
}

function reconOf(r: typeof cashReconciliations.$inferSelect): ReconView {
  return {
    expectedCash: r.expectedCashPaise,
    expectedCard: r.expectedCardPaise,
    updatedAt: r.updatedAt,
    cashDiff: r.cashDiffPaise,
    cardDiff: r.cardDiffPaise,
    overall: r.overallDiffPaise,
    lockedAt: r.lockedAt,
  };
}

export type StaffCashDay = DeclarationView & {
  /** Only once locked: the Vista figures and the result. Staff never see Vista figures before. */
  locked: ReconView | null;
};

/** Every declaration of one staff member, newest first. Vista figures only for locked days (and inside pending requests). */
export async function getMyCash(userId: string): Promise<StaffCashDay[]> {
  const [days, recons] = await Promise.all([
    load(eq(cashDeclarations.userId, userId)),
    db.select().from(cashReconciliations).where(eq(cashReconciliations.userId, userId)),
  ]);
  return days.map((d) => {
    const r = d.status === "LOCKED" ? recons.find((x) => x.businessDate === d.businessDate && x.lockedAt) : undefined;
    return { ...d, locked: r ? reconOf(r) : null };
  });
}

export type AdminCashRow = {
  userId: string;
  fullName: string;
  username: string;
  /** Roster shift that day; null when not on the roster (declared anyway). */
  shift: Shift | null;
  /** On week off that day (listed only if they declared before the roster changed). */
  weekOff: boolean;
  declaration: DeclarationView | null;
  recon: ReconView | null;
};

/**
 * One row per person expected to declare on a day (everyone with a working
 * roster shift, i.e. not on week off), plus anyone else who declared.
 */
export async function getDayCash(businessDate: string): Promise<AdminCashRow[]> {
  const [roster, declarations, recons] = await Promise.all([
    getRoster(businessDate),
    load(eq(cashDeclarations.businessDate, businessDate)),
    db.select().from(cashReconciliations).where(eq(cashReconciliations.businessDate, businessDate)),
  ]);
  const shifts = Object.fromEntries(Object.entries(roster).filter((e): e is [string, Shift] => e[1] !== WEEK_OFF));
  const ids = [...new Set([...Object.keys(shifts), ...declarations.map((d) => d.userId), ...recons.map((r) => r.userId)])];
  if (ids.length === 0) return [];
  const people = await db
    .select({ id: users.id, fullName: users.fullName, username: users.username, role: users.role })
    .from(users)
    .where(inArray(users.id, ids));
  return people
    .filter((p) => p.role !== "ADMIN")
    .map((p) => {
      const r = recons.find((x) => x.userId === p.id);
      return {
        userId: p.id,
        fullName: p.fullName,
        username: p.username,
        shift: shifts[p.id] ?? null,
        weekOff: roster[p.id] === WEEK_OFF,
        declaration: declarations.find((d) => d.userId === p.id) ?? null,
        recon: r ? reconOf(r) : null,
      };
    })
    .sort((a, b) => a.fullName.localeCompare(b.fullName));
}

/** Today's declaration status for the staff home card (null: not submitted). */
export async function getCashStatus(userId: string, businessDate: string): Promise<CashStatus | null> {
  const [row] = await db
    .select({ status: cashDeclarations.status })
    .from(cashDeclarations)
    .where(and(eq(cashDeclarations.userId, userId), eq(cashDeclarations.businessDate, businessDate)));
  return row?.status ?? null;
}
