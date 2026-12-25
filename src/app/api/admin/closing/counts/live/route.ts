import type { NextRequest } from "next/server";
import { getSession } from "@/lib/auth/dal";
import { stockEntryVersion } from "@/lib/data/live-version";
import { isAdminRole } from "@/lib/roles";
import { uuidSchema } from "@/lib/validation";

const NO_STORE = { "Cache-Control": "private, no-store" };

/**
 * GET /api/admin/closing/counts/live?entry=<id> → { version }
 * Admin or duty officer: the version of what a staff count's page shows (the count, its
 * products and its history). The page asks every few seconds while it is on screen.
 */
export async function GET(request: NextRequest) {
  const session = await getSession();
  if (!session) return Response.json({ error: "Not signed in" }, { status: 401, headers: NO_STORE });
  if (!isAdminRole(session.role)) return Response.json({ error: "Forbidden" }, { status: 403, headers: NO_STORE });

  const entry = uuidSchema.safeParse(request.nextUrl.searchParams.get("entry"));
  if (!entry.success) return Response.json({ error: "Invalid count" }, { status: 400, headers: NO_STORE });
  return Response.json({ version: await stockEntryVersion(entry.data) }, { headers: NO_STORE });
}
