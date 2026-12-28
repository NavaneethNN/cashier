import type { NextRequest } from "next/server";
import { qrGuestVersion } from "@kg/qr/orders";
import { liveStream } from "@kg/qr/live-stream";

/**
 * GET /api/live/stream?order=<id>&k=<key> → a push stream for a guest's order tracker: tells it the
 * moment their order changes, so it checks /api/live at once (see packages/qr/src/live-stream.ts).
 */
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const id = params.get("order") ?? "";
  if ((await qrGuestVersion(id, params.get("k") ?? "")) === null) {
    return Response.json({ error: "Not found" }, { status: 404, headers: { "Cache-Control": "private, no-store" } });
  }
  const mine = `order:${id.toLowerCase()}`;
  return liveStream(request.signal, (payload) => payload === mine);
}
