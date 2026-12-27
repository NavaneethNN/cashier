import type { NextRequest } from "next/server";
import { getSession } from "@/lib/auth/dal";
import { can } from "@/lib/permissions";
import { menuPhotoResponse } from "@kg/qr/photos";

/** GET /api/qr/menu-photos/<id>: a menu item's photo, for people with access to the QR menu. */
export async function GET(_request: NextRequest, ctx: RouteContext<"/api/qr/menu-photos/[id]">) {
  const session = await getSession();
  if (!session) return new Response("Not signed in", { status: 401, headers: { "Cache-Control": "no-store" } });
  if (!can(session.access, "qr_menu")) return new Response("Forbidden", { status: 403, headers: { "Cache-Control": "no-store" } });
  return menuPhotoResponse((await ctx.params).id, { onMenu: false, cache: "private, max-age=31536000, immutable" });
}
