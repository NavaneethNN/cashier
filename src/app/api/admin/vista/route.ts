import type { NextRequest } from "next/server";
import { getSession } from "@/lib/auth/dal";
import { getPeriodSheets } from "@/lib/data/vista";
import { isIsoDate } from "@/lib/dates";
import { buildStockSheet, stockSheetFileName } from "@/lib/stock-sheet";
import { isVistaPeriod } from "@/lib/vista-period";
import { sheetLocation } from "@/lib/vista-sheet";

/**
 * GET /api/admin/vista?date=YYYY-MM-DD&period=morning|evening|day[&sheet=gold|lobby-lounge]
 * Admin-only download of a Stock Closing Sheet (the template format), filled per the
 * closing guide: Opening, Received, Wastage, Sales and Vista Closing from Vista,
 * Physical Closing from the staff closing counts, with the template's Total and
 * Variance formulas. With `sheet`, one location (its own report and counts: Gold, or
 * Lobby with Lounge); without it, the overall sheet (Gold + Lobby reports and Gold +
 * Lobby + Lounge counts added). Needs the report(s) or at least one submitted closing
 * count; the other part stays blank. A section still counting is named in the title, and
 * its counts are added once it submits.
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
  const which = params.get("sheet");
  if (which !== null && which !== "gold" && which !== "lobby-lounge")
    return Response.json({ error: "Unknown sheet" }, { status: 400 });

  const [p] = await getPeriodSheets(date, [period]);
  const info = p.period;
  const loc = which ? p.locations.find((l) => l.key === which)! : null;
  const sheet = loc ? loc.sheet : p.sheet;
  const rows = loc ? loc.rows : p.rows;
  const hasVista = loc ? Boolean(loc.upload) : p.vistaReady;
  const title = loc ? `${info.title}: ${loc.title}` : `${info.title}: overall`;
  if (!hasVista && sheet.counted.length === 0) {
    return new Response(
      `${title}: upload the Vista report${loc ? "" : "s"} or submit a closing count first (waiting for ${sheet.waitingFor.join(", ")}).`,
      {
        status: 409,
        headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "private, no-store" },
      },
    );
  }

  const buffer = await buildStockSheet({
    sheetName: loc ? loc.title : info.label,
    location: sheetLocation(loc ? loc.title.toUpperCase() : "GOLD + LOBBY + LOUNGE", sheet),
    shift: info.label,
    date,
    staffNames: sheet.staffNames,
    rows,
  });
  const fileTitle = loc ? `${loc.title} ${info.label}` : `Overall ${info.label}`;
  return new Response(new Uint8Array(buffer), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${stockSheetFileName(fileTitle, date)}"`,
      "Content-Length": String(buffer.length),
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
