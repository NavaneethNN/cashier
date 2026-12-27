/**
 * Matching Razorpay's settlement report with the app's online payments (Admin → Payments). Pure.
 * Reads the "Settlement Recon" CSV from Razorpay → Reports: one row per payment, refund or
 * adjustment, with `entity_id` (pay_…, rfnd_…), `type`, `amount`, `fee`, `tax` in rupees.
 */

export type SettlementRow = { entityId: string; type: string; amountPaise: number; feePaise: number; taxPaise: number; paymentId: string | null };

/** A CSV line split into cells, with "quoted, cells" and "" escapes. */
function cells(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!;
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cur += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") {
      out.push(cur);
      cur = "";
    } else cur += ch;
  }
  out.push(cur);
  return out.map((c) => c.trim());
}

/** "1,234.50" or "1234.5" rupees -> paise; blank is 0. */
function paise(text: string | undefined): number {
  const t = (text ?? "").replace(/[₹,\s]/g, "");
  if (!t) return 0;
  const n = Number(t);
  return Number.isFinite(n) ? Math.round(n * 100) : 0;
}

/** Null when the file has no header row with entity_id and type. */
export function parseSettlementCsv(csv: string): SettlementRow[] | null {
  const lines = csv.replace(/^\uFEFF/, "").split(/\r?\n/).filter((l) => l.trim());
  const headerAt = lines.findIndex((l) => {
    const h = cells(l).map((c) => c.toLowerCase());
    return h.includes("entity_id") && h.includes("type");
  });
  if (headerAt < 0) return null;
  const header = cells(lines[headerAt]!).map((c) => c.toLowerCase());
  const col = (name: string) => header.indexOf(name);
  const [iId, iType, iAmount, iCredit, iDebit, iFee, iTax, iPay] = ["entity_id", "type", "amount", "credit", "debit", "fee", "tax", "payment_id"].map(col);
  const rows: SettlementRow[] = [];
  for (const line of lines.slice(headerAt + 1)) {
    const c = cells(line);
    const entityId = c[iId!] ?? "";
    if (!entityId) continue;
    const amount = iAmount! >= 0 ? paise(c[iAmount!]) : Math.max(paise(c[iCredit!]), paise(c[iDebit!]));
    rows.push({
      entityId,
      type: (c[iType!] ?? "").toLowerCase(),
      amountPaise: Math.abs(amount),
      feePaise: iFee! >= 0 ? paise(c[iFee!]) : 0,
      taxPaise: iTax! >= 0 ? paise(c[iTax!]) : 0,
      paymentId: iPay! >= 0 ? c[iPay!] || null : null,
    });
  }
  return rows;
}

export type AppPayment = { razorpayPaymentId: string | null; amountPaise: number; status: "created" | "paid" | "refunded"; orderNumber: number | null; refundId: string | null; refundedPaise: number | null };

export type SettlementResult = {
  matched: number;
  matchedPaise: number;
  feesPaise: number;
  taxPaise: number;
  refundsMatched: number;
  refundsPaise: number;
  /** Paid in the app but not in the report yet (settled later, or missing). */
  notSettled: { orderNumber: number | null; paymentId: string; amountPaise: number }[];
  /** In the report with a different amount than the app took. */
  amountMismatch: { orderNumber: number | null; paymentId: string; appPaise: number; reportPaise: number }[];
  /** Payments in the report that aren't QR orders of this day (other days, or other sales on the account). */
  notInApp: { paymentId: string; amountPaise: number }[];
};

export function compareSettlement(rows: SettlementRow[], payments: AppPayment[]): SettlementResult {
  const reportPayments = new Map(rows.filter((r) => r.type === "payment").map((r) => [r.entityId, r]));
  const reportRefunds = new Map(rows.filter((r) => r.type === "refund").map((r) => [r.entityId, r]));
  const result: SettlementResult = { matched: 0, matchedPaise: 0, feesPaise: 0, taxPaise: 0, refundsMatched: 0, refundsPaise: 0, notSettled: [], amountMismatch: [], notInApp: [] };
  const ours = new Set<string>();
  for (const p of payments) {
    if (!p.razorpayPaymentId || p.status === "created") continue;
    ours.add(p.razorpayPaymentId);
    const r = reportPayments.get(p.razorpayPaymentId);
    if (!r) {
      result.notSettled.push({ orderNumber: p.orderNumber, paymentId: p.razorpayPaymentId, amountPaise: p.amountPaise });
      continue;
    }
    if (r.amountPaise !== p.amountPaise) {
      result.amountMismatch.push({ orderNumber: p.orderNumber, paymentId: p.razorpayPaymentId, appPaise: p.amountPaise, reportPaise: r.amountPaise });
      continue;
    }
    result.matched++;
    result.matchedPaise += r.amountPaise;
    result.feesPaise += r.feePaise;
    result.taxPaise += r.taxPaise;
    if (p.refundId && reportRefunds.has(p.refundId)) {
      result.refundsMatched++;
      result.refundsPaise += reportRefunds.get(p.refundId)!.amountPaise;
    }
  }
  for (const [id, r] of reportPayments) if (!ours.has(id)) result.notInApp.push({ paymentId: id, amountPaise: r.amountPaise });
  return result;
}
