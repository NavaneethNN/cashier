import type { NextRequest } from "next/server";
import { getSession } from "@/lib/auth/dal";
import { getOverall } from "@/lib/data/vista";
import { isIsoDate } from "@/lib/dates";
import { buildOverallWorkbook } from "@/lib/vista-excel";

/**
 * GET /api/admin/vista/overall?date=YYYY-MM-DD
 * Admin-only Excel: Gold + Lobby + Lounge closing against both uploaded Vista reports,
 * with each product's overall shortage or excess. Needs both Vista reports uploaded
 * and all three closing counts submitted.
 */
export async function GET(request: NextRequest) {
  const session = await getSession();
  if (!session)
    return Response.json({ error: "Not signed in" }, { status: 401 });
  if (session.role !== "ADMIN")
    return Response.json({ error: "Forbidden" }, { status: 403 });

  const date = request.nextUrl.searchParams.get("date") ?? "";
  if (!isIsoDate(date))
    return Response.json(
      { error: "Provide a valid date (YYYY-MM-DD)" },
      { status: 400 },
    );

  const overall = await getOverall(date);
  if (!overall.ready) {
    return new Response(
      `The overall closing is not ready: ${overall.missing.join("; ")}.`,
      {
        status: 409,
        headers: {
          "Content-Type": "text/plain; charset=utf-8",
          "Cache-Control": "private, no-store",
        },
      },
    );
  }
  const buffer = await buildOverallWorkbook({
    date,
    rows: overall.rows,
    summary: overall.summary,
    sources: overall.sources,
  });
  const [y, m, d] = date.split("-");
  return new Response(new Uint8Array(buffer), {
    headers: {
      "Content-Type":
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="Overall-Closing_${d}-${m}-${y}.xlsx"`,
      "Content-Length": String(buffer.length),
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
