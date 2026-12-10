import type { NextRequest } from "next/server";
import { getSession } from "@/lib/auth/dal";
import { getStockSheets } from "@/lib/data/vista";
import { isIsoDate } from "@/lib/dates";
import { buildStockSheet, stockSheetFileName } from "@/lib/stock-sheet";
import { isVistaSheetKey, type VistaSheetKey } from "@/lib/vista-sheet";

/** Tab name and the location in the title, per sheet. */
const LABELS: Record<VistaSheetKey, { tab: string; location: string }> = {
  kitchen: { tab: "Kitchen", location: "KITCHEN" },
  gold: { tab: "Gold", location: "GOLD" },
  "lobby-lounge": { tab: "Lobby", location: "LOBBY" },
};

/**
 * GET /api/admin/vista?date=YYYY-MM-DD&sheet=kitchen|gold|lobby-lounge
 * Admin-only download of the Stock Closing Sheet (the expected output format):
 * Opening, Received, Wastage, Sales and Vista Closing from the uploaded Vista report,
 * Physical Closing from the staff closing counts (Lobby + Lounge added together), and
 * the sheet's Total and Variance formulas. Needs the Vista report uploaded or the
 * closing submitted; Physical Closing stays blank until every section has submitted.
 */
export async function GET(request: NextRequest) {
  const session = await getSession();
  if (!session) return Response.json({ error: "Not signed in" }, { status: 401 });
  if (session.role !== "ADMIN") return Response.json({ error: "Forbidden" }, { status: 403 });

  const params = request.nextUrl.searchParams;
  const date = params.get("date") ?? "";
  if (!isIsoDate(date))
    return Response.json({ error: "Provide a valid date (YYYY-MM-DD)" }, { status: 400 });
  const key = params.get("sheet");
  if (!isVistaSheetKey(key)) return Response.json({ error: "Unknown sheet" }, { status: 400 });

  const [{ sheet, upload, rows }] = await getStockSheets(date, [key]);
  if (!upload && !sheet.ready) {
    return new Response(
      `${sheet.title}: upload the Vista report or submit the closing count first (waiting for ${sheet.waitingFor.join(", ")}).`,
      {
        status: 409,
        headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "private, no-store" },
      },
    );
  }

  const buffer = await buildStockSheet({
    sheetName: LABELS[key].tab,
    location: LABELS[key].location,
    date,
    staffNames: sheet.ready ? sheet.staffNames : [],
    rows,
  });
  return new Response(new Uint8Array(buffer), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${stockSheetFileName(sheet.title, date)}"`,
      "Content-Length": String(buffer.length),
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
