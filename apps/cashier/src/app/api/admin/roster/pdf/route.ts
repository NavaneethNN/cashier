import type { NextRequest } from "next/server";
import { getSession } from "@/lib/auth/dal";
import { getRosterRange } from "@/lib/data/roster";
import { formatDate, formatDateTime, isIsoDate } from "@kg/core/dates";
import { datesBetween, MAX_RANGE_DAYS } from "@/lib/roster";
import { renderRosterPdf } from "@/lib/roster-pdf";
import { can } from "@/lib/permissions";

/** GET ?from=YYYY-MM-DD&to=YYYY-MM-DD → the duty roster for those dates as a PDF (Read access to Duty Roster, at most a month). */
export async function GET(request: NextRequest) {
  const session = await getSession();
  if (!session || !can(session.access, "roster")) return new Response("Forbidden", { status: 403 });
  const from = request.nextUrl.searchParams.get("from");
  const to = request.nextUrl.searchParams.get("to");
  if (!isIsoDate(from) || !isIsoDate(to) || to < from) return new Response("Invalid dates", { status: 400 });
  if (datesBetween(from, to).length > MAX_RANGE_DAYS) return new Response(`At most ${MAX_RANGE_DAYS} days`, { status: 400 });

  const range = await getRosterRange(from, to);
  const bytes = await renderRosterPdf(range, { printedAt: formatDateTime(new Date()) });
  const name = from === to ? `Duty Roster ${formatDate(from)}.pdf` : `Duty Roster ${formatDate(from)} to ${formatDate(to)}.pdf`;
  return new Response(new Blob([bytes as BlobPart], { type: "application/pdf" }), {
    headers: {
      "Content-Disposition": `attachment; filename="${name.replace(/[^\w .&-]/g, "")}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
