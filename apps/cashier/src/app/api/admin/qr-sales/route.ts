import type { NextRequest } from "next/server";
import { getSession } from "@/lib/auth/dal";
import { getBusinessDate } from "@kg/core/dates";
import { can } from "@/lib/permissions";
import { getQrDayReport } from "@kg/qr/report";
import { buildQrSalesWorkbook } from "@/lib/qr/report-excel";

/** GET /api/admin/qr-sales?date=YYYY-MM-DD — read access to QR orders: the day's QR sales as Excel. */
export async function GET(request: NextRequest) {
  const session = await getSession();
  if (!session) return Response.json({ error: "Not signed in" }, { status: 401 });
  if (!can(session.access, "qr_orders")) return Response.json({ error: "Forbidden" }, { status: 403 });
  const today = getBusinessDate();
  const asked = request.nextUrl.searchParams.get("date") ?? "";
  const date = /^\d{4}-\d{2}-\d{2}$/.test(asked) && asked <= today ? asked : today;
  const buffer = await buildQrSalesWorkbook(await getQrDayReport(date));
  return new Response(new Uint8Array(buffer), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="qr-sales-${date}.xlsx"`,
      "Content-Length": String(buffer.length),
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
