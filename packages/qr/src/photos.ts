import "server-only";
import { and, eq, exists } from "drizzle-orm";
import { db } from "@kg/db";
import { qrMenuItems, qrMenuPhotos } from "@kg/db/schema";

/** Menu photos are made smaller than this by the browser before they are sent. */
export const MENU_PHOTO_MAX_BYTES = 300 * 1024;

/** JPEG or WebP by its first bytes, whatever the sender says; null for anything else. */
export function photoMime(bytes: Uint8Array): "image/jpeg" | "image/webp" | null {
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  const text = (from: number, to: number) => String.fromCharCode(...bytes.subarray(from, to));
  return bytes.length > 12 && text(0, 4) === "RIFF" && text(8, 12) === "WEBP" ? "image/webp" : null;
}

/**
 * A menu photo as a response, cached for good (a new photo has a new id). `onMenu`: only photos a
 * menu item uses now, for the public ordering app.
 */
export async function menuPhotoResponse(id: string, { onMenu, cache }: { onMenu: boolean; cache: string }): Promise<Response> {
  const missing = () => new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });
  if (!/^[0-9a-f-]{36}$/i.test(id)) return missing();
  const used = db
    .select({ id: qrMenuItems.id })
    .from(qrMenuItems)
    .where(and(eq(qrMenuItems.photoId, qrMenuPhotos.id), eq(qrMenuItems.isActive, true)));
  const [photo] = await db
    .select({ mime: qrMenuPhotos.mime, data: qrMenuPhotos.data })
    .from(qrMenuPhotos)
    .where(and(eq(qrMenuPhotos.id, id), onMenu ? exists(used) : undefined));
  if (!photo) return missing();
  return new Response(Buffer.from(photo.data, "base64"), {
    headers: { "Content-Type": photo.mime, "Cache-Control": cache, "X-Content-Type-Options": "nosniff" },
  });
}
