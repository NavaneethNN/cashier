import "server-only";
import { and, eq, inArray } from "drizzle-orm";
import { db, withTransaction } from "@kg/db";
import { users } from "@kg/db/schema";
import { dataAudit } from "@kg/core/audit";
import { getRoster } from "@/lib/data/allocation";
import { getDayCash } from "@/lib/data/cash";
import { dataTables, isTestMode } from "@kg/core/test-mode";
import { isCashAccount } from "@/lib/data/staff-filter";
import { WEEK_OFF } from "@/lib/shifts";
import { handlesMoney, reportLines, type ShiftSummary, type VistaCashAction, type VistaCashLine, type VistaCashPlan } from "@/lib/vista-cash";

/**
 * What uploading a Cashier Shift Summary for `date` does: each Vista user with
 * cash or card is matched to the staff account whose Staff ID is their Vista
 * user number, and their Vista cash and card figures are filled in, under the
 * same rules as typing them (never for a locked record or while a request waits).
 */
/** `uploaderId`: the person uploading; a duty officer's own line is never filled by them (see "own"). */
export async function planVistaCash(summary: ShiftSummary, date: string, fileName: string, uploaderId?: string): Promise<VistaCashPlan> {
  const money = summary.cashiers.filter(handlesMoney);
  const ids = money.map((c) => c.vistaId);
  const [board, roster, testMode, staff] = await Promise.all([
    getDayCash(date),
    getRoster(date),
    isTestMode(),
    ids.length
      ? db
          .select({ id: users.id, fullName: users.fullName, username: users.username, isActive: users.isActive })
          .from(users)
          .where(and(inArray(users.username, ids), isCashAccount()))
      : [],
  ]);

  const lines: VistaCashLine[] = money.map((c) => {
    const s = staff.find((x) => x.username === c.vistaId);
    const row = s ? board.find((r) => r.userId === s.id) : undefined;
    const d = row?.declaration ?? null;
    const previous = row?.recon ? { cash: row.recon.expectedCash, card: row.recon.expectedCard } : null;
    const same = previous?.cash === c.cash && previous?.card === c.card;
    const action: VistaCashAction = !s
      ? "no-staff"
      : s.id === uploaderId
        ? "own"
        : !s.isActive
          ? "inactive"
          : c.cash < 0 || c.card < 0
            ? "negative"
            : d?.status === "LOCKED"
              ? same
                ? "locked"
                : "locked-differs"
              : d && d.status !== "SUBMITTED"
                ? same
                  ? "unchanged"
                  : "pending"
                : !d && !testMode && roster[s.id] === WEEK_OFF
                  ? "week-off"
                  : !row && c.cash === 0 && c.card === 0
                    ? "nothing"
                    : same
                      ? "unchanged"
                      : "fill";
    return {
      vistaId: c.vistaId,
      vistaName: c.name,
      staff: s ? { userId: s.id, fullName: s.fullName } : null,
      cash: c.cash,
      card: c.card,
      creditCard: c.creditCard,
      paytm: c.paytm,
      other: c.other,
      previous,
      declared: d ? { cash: d.cash, card: d.card } : null,
      action,
    };
  });

  const inReport = new Set(summary.cashiers.map((c) => c.vistaId));
  return {
    date,
    period: summary.period,
    fileName,
    total: summary.total,
    lines,
    notInReport: board.filter((r) => !r.weekOff && !inReport.has(r.username)).map((r) => ({ fullName: r.fullName, username: r.username })),
    otherUsers: summary.cashiers.length - money.length,
  };
}

/**
 * Saves the report for the date (who must declare: replaces an earlier upload)
 * and writes the plan's "fill" lines, in one transaction, checking each record
 * again under lock.
 */
export async function applyVistaCash(plan: VistaCashPlan, adminId: string): Promise<VistaCashPlan> {
  const { cashDeclarations, cashReconciliations, cashVistaReports } = await dataTables();
  const lines = plan.lines.map((l) => ({ ...l }));
  const applied = await withTransaction(async (tx) => {
    const saved = {
      fileName: plan.fileName.slice(0, 255),
      period: plan.period.slice(0, 120),
      lines: reportLines(plan),
      uploadedBy: adminId,
      uploadedAt: new Date(),
    };
    await tx
      .insert(cashVistaReports)
      .values({ businessDate: plan.date, ...saved })
      .onConflictDoUpdate({ target: cashVistaReports.businessDate, set: saved });
    let n = 0;
    for (const l of lines) {
      if (l.action !== "fill" || !l.staff) continue;
      const userId = l.staff.userId;
      // Nobody fills their own Vista figures (a duty officer who bills): another officer or the admin does.
      if (userId === adminId) {
        l.action = "own";
        continue;
      }
      const [d] = await tx
        .select({ id: cashDeclarations.id, status: cashDeclarations.status })
        .from(cashDeclarations)
        .where(and(eq(cashDeclarations.userId, userId), eq(cashDeclarations.businessDate, plan.date)))
        .for("update");
      if (d && d.status !== "SUBMITTED") {
        l.action = d.status === "LOCKED" ? "locked-differs" : "pending";
        continue;
      }
      const [r] = await tx
        .select()
        .from(cashReconciliations)
        .where(and(eq(cashReconciliations.userId, userId), eq(cashReconciliations.businessDate, plan.date)))
        .for("update");
      const old = { cash: r?.expectedCashPaise ?? null, card: r?.expectedCardPaise ?? null };
      if (old.cash === l.cash && old.card === l.card) {
        l.action = "unchanged";
        continue;
      }
      const now = new Date();
      if (r)
        await tx
          .update(cashReconciliations)
          .set({ expectedCashPaise: l.cash, expectedCardPaise: l.card, enteredBy: adminId, updatedAt: now })
          .where(and(eq(cashReconciliations.userId, userId), eq(cashReconciliations.businessDate, plan.date)));
      else
        await tx
          .insert(cashReconciliations)
          .values({
            userId,
            businessDate: plan.date,
            expectedCashPaise: l.cash,
            expectedCardPaise: l.card,
            enteredBy: adminId,
          })
          // Another admin may have saved this person's first figures a moment ago: last save wins.
          .onConflictDoUpdate({
            target: [cashReconciliations.userId, cashReconciliations.businessDate],
            set: { expectedCashPaise: l.cash, expectedCardPaise: l.card, enteredBy: adminId, updatedAt: new Date() },
          });
      await dataAudit(
        {
          userId: adminId,
          action: "CASH_VISTA_SAVED",
          entityType: "cash_declaration",
          entityId: d?.id ?? `${userId}:${plan.date}`,
          oldValue: { vistaCash: old.cash, vistaCard: old.card },
          newValue: {
            staff: l.staff.fullName,
            businessDate: plan.date,
            vistaCash: l.cash,
            vistaCard: l.card,
            creditCard: l.creditCard,
            paytm: l.paytm,
            source: plan.fileName,
          },
        },
        tx,
      );
      l.previous = old;
      n++;
    }
    await dataAudit(
      {
        userId: adminId,
        action: "CASH_VISTA_UPLOADED",
        entityType: "cash_declaration",
        entityId: plan.date,
        newValue: {
          businessDate: plan.date,
          file: plan.fileName,
          period: plan.period,
          filled: n,
          mustDeclare: lines.filter((l) => l.staff && (l.cash !== 0 || l.card !== 0)).map((l) => l.staff!.fullName),
          noStaff: lines.filter((l) => l.action === "no-staff").map((l) => `${l.vistaName} (${l.vistaId})`),
        },
      },
      tx,
    );
    return n;
  });
  return { ...plan, lines, applied };
}
