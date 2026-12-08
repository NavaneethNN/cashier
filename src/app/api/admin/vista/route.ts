import type { NextRequest } from "next/server";
import { getSession } from "@/lib/auth/dal";
import { getVistaSheets } from "@/lib/data/vista";
import { isIsoDate } from "@/lib/dates";
import { buildVistaWorkbook, vistaFileName } from "@/lib/vista-excel";
import { isVistaSheetKey } from "@/lib/vista-sheet";

/**
 * GET /api/admin/vista?date=YYYY-MM-DD[&sheet=kitchen|gold|lobby-lounge]
 * Admin-only download of the Vista "Stock Closing Sheet" with Physical Closing filled
 * from the staff closing counts. Without `sheet`, all three sheets in one workbook.
 * Refused until every section of the requested sheet(s) has submitted its closing count.
 */
export async function GET(request: NextRequest) {
  const session = await getSession();
  if (!session)
    return Response.json({ error: "Not signed in" }, { status: 401 });
  if (session.role !== "ADMIN")
    return Response.json({ error: "Forbidden" }, { status: 403 });

  const params = request.nextUrl.searchParams;
  const date = params.get("date") ?? "";
  if (!isIsoDate(date))
    return Response.json(
      { error: "Provide a valid date (YYYY-MM-DD)" },
      { status: 400 },
    );
  const sheet = params.get("sheet");
  if (sheet !== null && !isVistaSheetKey(sheet))
    return Response.json({ error: "Unknown sheet" }, { status: 400 });

  const sheets = await getVistaSheets(date, sheet ? [sheet] : undefined);
  const waiting = sheets.filter((s) => !s.ready);
  if (waiting.length) {
    const detail = waiting
      .map((s) => `${s.title}: ${s.waitingFor.join(", ")}`)
      .join("; ");
    return new Response(
      `The closing count is not submitted yet (${detail}). Download it once closing is done.`,
      {
        status: 409,
        headers: {
          "Content-Type": "text/plain; charset=utf-8",
          "Cache-Control": "private, no-store",
        },
      },
    );
  }

  const buffer = await buildVistaWorkbook(sheets);
  return new Response(new Uint8Array(buffer), {
    headers: {
      "Content-Type":
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${vistaFileName(date, sheets)}"`,
      "Content-Length": String(buffer.length),
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
