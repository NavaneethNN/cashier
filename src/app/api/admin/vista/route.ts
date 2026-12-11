import type { NextRequest } from "next/server";
import { getSession } from "@/lib/auth/dal";
import { getPeriodSheets } from "@/lib/data/vista";
import { isIsoDate } from "@/lib/dates";
import { buildStockSheet, stockSheetFileName } from "@/lib/stock-sheet";
import { isVistaPeriod } from "@/lib/vista-period";

/**
 * GET /api/admin/vista?date=YYYY-MM-DD&period=morning|evening|day
 * Admin-only download of the period's Stock Closing Sheet (the expected output format):
 * Opening, Received, Wastage, Sales and Vista Closing from the Gold and Lobby + Lounge
 * Vista reports added together, Physical Closing from the Gold + Lobby + Lounge closing
 * counts of the period's shift added together, with the sheet's Total and Variance
 * formulas. Needs both Vista reports or the closing counts; the other part stays blank.
 */
export async function GET(request: NextRequest) {
  const session = await getSession();
  if (!session) return Response.json({ error: "Not signed in" }, { status: 401 });
  if (session.role !== "ADMIN") return Response.json({ error: "Forbidden" }, { status: 403 });

  const params = request.nextUrl.searchParams;
  const date = params.get("date") ?? "";
  if (!isIsoDate(date))
    return Response.json({ error: "Provide a valid date (YYYY-MM-DD)" }, { status: 400 });
  const period = params.get("period");
  if (!isVistaPeriod(period)) return Response.json({ error: "Unknown period" }, { status: 400 });

  const [{ period: info, sheet, vistaReady, rows }] = await getPeriodSheets(date, [period]);
  if (!vistaReady && !sheet.ready) {
    return new Response(
      `${info.title}: upload both Vista reports or submit the closing counts first (waiting for ${sheet.waitingFor.join(", ")}).`,
      {
        status: 409,
        headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "private, no-store" },
      },
    );
  }

  const buffer = await buildStockSheet({
    sheetName: info.label,
    location: "GOLD + LOBBY + LOUNGE",
    shift: info.label,
    date,
    staffNames: sheet.ready ? sheet.staffNames : [],
    rows,
  });
  return new Response(new Uint8Array(buffer), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${stockSheetFileName(info.label, date)}"`,
      "Content-Length": String(buffer.length),
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
