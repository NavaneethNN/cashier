/**
 * Vouchers (client-safe, pure). A staff member closing their cash enters each
 * voucher they took instead of cash: its amount and a live photo taken with
 * the app's own camera screen (no file picker, no gallery). While voucher
 * photos are turned off (Admin → Settings → Voucher photo, off by default) a
 * description takes the photo's place; the photo code is kept for when it is on. The amounts are
 * part of their cash total (notes + coins + change cash + vouchers), compared
 * with Vista. A duty officer or the admin then checks each one:
 *
 *  PENDING   waiting to be checked; the record cannot be locked yet
 *  VERIFIED  checked against the photo: it counts as cash
 *  REJECTED  not accepted (with a note): its amount is taken off the cash
 *            total. The staff member can send a new photo, which makes it
 *            PENDING again and adds the amount back.
 */

export const VOUCHER_STATUSES = ["PENDING", "VERIFIED", "REJECTED"] as const;
export type VoucherStatus = (typeof VOUCHER_STATUSES)[number];

export const VOUCHER_LABEL: Record<VoucherStatus, { staff: string; admin: string }> = {
  PENDING: { staff: "Waiting for the duty officer to check", admin: "To check" },
  VERIFIED: { staff: "Verified", admin: "Verified" },
  REJECTED: { staff: "Rejected: not counted in your cash", admin: "Rejected" },
};

/** Most vouchers on one declaration. */
export const MAX_VOUCHERS = 10;
/** Longest note on a rejection. */
export const VOUCHER_NOTE_MAX = 300;
/** Longest description of a voucher (what it is for). */
export const VOUCHER_DESCRIPTION_MAX = 120;

/** The photo the camera screen sends: a JPEG, longest side at most this many pixels. */
export const PHOTO_MAX_SIDE = 1600;
export const PHOTO_QUALITY = 0.8;
/** Bytes accepted for one photo (the camera screen's are usually 150 to 400 KB). */
export const PHOTO_MAX_BYTES = 1_048_576;
export const PHOTO_MIN_BYTES = 2_000;

/** True when the bytes start like a JPEG file (FF D8 FF) and end like one (FF D9). */
export function isJpeg(bytes: Uint8Array): boolean {
  if (bytes.length < 4) return false;
  const head = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  // Some encoders pad after the end marker; look for it in the last few bytes.
  let tail = false;
  for (let i = bytes.length - 2; i >= Math.max(0, bytes.length - 64); i--) {
    if (bytes[i] === 0xff && bytes[i + 1] === 0xd9) {
      tail = true;
      break;
    }
  }
  return head && tail;
}

/** Why a photo upload is refused, or null when it is fine. */
export function photoRefusal(bytes: Uint8Array): string | null {
  if (bytes.length < PHOTO_MIN_BYTES) return "The photo is empty. Take it again.";
  if (bytes.length > PHOTO_MAX_BYTES) return "The photo is too large. Take it again.";
  if (!isJpeg(bytes)) return "Only photos taken with the camera here are accepted.";
  return null;
}

/** Width and height for a capture: the longest side at most PHOTO_MAX_SIDE, never enlarged. */
export function captureSize(width: number, height: number, maxSide = PHOTO_MAX_SIDE): { width: number; height: number } {
  if (!(width > 0) || !(height > 0)) return { width: 0, height: 0 };
  const scale = Math.min(1, maxSide / Math.max(width, height));
  return { width: Math.round(width * scale), height: Math.round(height * scale) };
}

/** One voucher as typed on the form: the amount text, the id of its uploaded photo ("" for none) and what it is for. */
export type VoucherInput = { amount: string; photoId: string; description?: string };

/** A description as it is stored: spaces collapsed and trimmed. */
export const cleanVoucherDescription = (raw: unknown) => (typeof raw === "string" ? raw.replace(/\s+/g, " ").trim() : "");

/** The voucher total that counts in the cash: every voucher not rejected. */
export function countedVoucherTotal(vouchers: { amount: number; status: VoucherStatus }[]): number {
  return vouchers.reduce((s, v) => s + (v.status === "REJECTED" ? 0 : v.amount), 0);
}
