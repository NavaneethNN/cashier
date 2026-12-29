import type { NextRequest } from "next/server";
import { getSession } from "@/lib/auth/dal";
import { buildCashHistoryWorkbook, cashHistoryFileName } from "@/lib/cash-excel";
import { historyRange } from "@/lib/cash-history";
import { getCashHistory, getCashPeople } from "@/lib/data/cash";
import { getBusinessDate } from "@kg/core/dates";
import { can } from "@/lib/permissions";

/**
 * GET /api/admin/cash/history/export?range=…&from=…&to=…&date=…&person=<Staff ID>
 * Read access to Cash & Card: Excel of the cash history page as filtered (same range rules).
 */
export async function GET(request: NextRequest) {
  const session = await getSession();
  if (!session) return Response.json({ error: "Not signed in" }, { status: 401 });
  if (!can(session.access, "cash")) return Response.json({ error: "Forbidden" }, { status: 403 });
  const params = Object.fromEntries(request.nextUrl.searchParams);
  const range = historyRange(params, getBusinessDate());
  const person = params.person ? (await getCashPeople()).find((p) => p.username === params.person) : undefined;
  if (params.person && !person) return Response.json({ error: "Nobody with this Staff ID has cash records" }, { status: 404 });
  const { days, people } = await getCashHistory({ from: range.from, to: range.to, userId: person?.userId, withUndeclared: true });
  const buffer = await buildCashHistoryWorkbook({
    label: person ? `${person.fullName} · ${range.label}` : range.label,
    from: range.from,
    to: range.to,
    days,
    people,
  });
  return new Response(new Uint8Array(buffer), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${cashHistoryFileName(range.from, range.to, person?.username)}"`,
      "Content-Length": String(buffer.length),
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
