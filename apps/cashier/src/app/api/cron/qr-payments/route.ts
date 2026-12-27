import { createHash, timingSafeEqual } from "node:crypto";
import type { NextRequest } from "next/server";
import { checkAllPayments } from "@kg/qr/payment-safety";

/** Seconds the check may take: it stops asking Razorpay after 45. */
export const maxDuration = 60;

const digest = (s: string) => createHash("sha256").update(s).digest();

/**
 * GET /api/cron/qr-payments
 * The scheduled payment check (vercel.json): asks Razorpay about unfinished payments, so one that
 * nobody came back for is still found. Vercel sends CRON_SECRET; nobody else gets in, and without
 * the variable the check is off. Running it twice does no harm.
 */
export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  const sent = request.headers.get("authorization") ?? "";
  if (!secret || !timingSafeEqual(digest(sent), digest(`Bearer ${secret}`))) return new Response("Unauthorized", { status: 401 });
  return Response.json({ checked: await checkAllPayments() }, { headers: { "Cache-Control": "no-store" } });
}
