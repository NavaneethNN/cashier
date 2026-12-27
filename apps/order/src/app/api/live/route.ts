import type { NextRequest } from "next/server";
import { qrGuestVersion } from "@kg/qr/orders";

const NO_STORE = { "Cache-Control": "private, no-store" };

/**
 * GET /api/live?order=<id>&k=<key> → { version }: when a guest's order last changed. Their tracker
 * asks every few seconds and reloads only when it changes.
 */
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const version = await qrGuestVersion(params.get("order") ?? "", params.get("k") ?? "");
  return version === null ? Response.json({ error: "Not found" }, { status: 404, headers: NO_STORE }) : Response.json({ version }, { headers: NO_STORE });
}
