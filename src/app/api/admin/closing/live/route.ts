import type { NextRequest } from "next/server";
import { getSession } from "@/lib/auth/dal";
import { closingPageVersion } from "@/lib/data/live-version";
import { isIsoDate } from "@/lib/dates";
import { editsClosing } from "@/lib/roles";
import { isVistaPeriod } from "@/lib/vista-period";

const NO_STORE = { "Cache-Control": "private, no-store" };

/**
 * GET /api/admin/closing/live?date=YYYY-MM-DD&period=morning|evening|day → { version }
 * Admin, duty officer or store person: the version of what the Stock Closing page of the date
 * and period shows (src/lib/data/live-version.ts). The page asks every few seconds while it
 * is on screen and refreshes itself when the version is not the one it shows.
 */
export async function GET(request: NextRequest) {
  const session = await getSession();
  if (!session) return Response.json({ error: "Not signed in" }, { status: 401, headers: NO_STORE });
  if (!editsClosing(session.role)) return Response.json({ error: "Forbidden" }, { status: 403, headers: NO_STORE });

  const params = request.nextUrl.searchParams;
  const date = params.get("date");
  const period = params.get("period");
  if (!isIsoDate(date) || !isVistaPeriod(period)) {
    return Response.json({ error: "Provide a valid date (YYYY-MM-DD) and period" }, { status: 400, headers: NO_STORE });
  }
  return Response.json({ version: await closingPageVersion(date, period) }, { headers: NO_STORE });
}
