import type { NextRequest } from "next/server";
import { getSession } from "@/lib/auth/dal";
import { buildCashWorkbook, cashFileName } from "@/lib/cash-excel";
import { getDayCash } from "@/lib/data/cash";
import { isIsoDate } from "@/lib/dates";

/**
 * GET /api/admin/cash/export?date=YYYY-MM-DD
 * Admin-only Excel of a day's cash & card reconciliation.
 */
export async function GET(request: NextRequest) {
  const session = await getSession();
  if (!session) return Response.json({ error: "Not signed in" }, { status: 401 });
  if (session.role !== "ADMIN") return Response.json({ error: "Forbidden" }, { status: 403 });
  const date = request.nextUrl.searchParams.get("date") ?? "";
  if (!isIsoDate(date)) return Response.json({ error: "Provide a valid date (YYYY-MM-DD)" }, { status: 400 });

  const buffer = await buildCashWorkbook(date, await getDayCash(date));
  return new Response(new Uint8Array(buffer), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${cashFileName(date)}"`,
      "Content-Length": String(buffer.length),
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
