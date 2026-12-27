import type { NextRequest } from "next/server";
import { menuPhotoResponse } from "@kg/qr/photos";

/** GET /api/photo/<id>: the photo of an item on the guest menu. */
export async function GET(_request: NextRequest, ctx: RouteContext<"/api/photo/[id]">) {
  return menuPhotoResponse((await ctx.params).id, { onMenu: true, cache: "public, max-age=31536000, immutable" });
}
