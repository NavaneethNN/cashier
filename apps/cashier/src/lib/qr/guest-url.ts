import "server-only";
import { headers } from "next/headers";
import QRCode from "qrcode";

/** The customer ordering app's port in development (apps/order/package.json). */
const DEV_PORT = 3001;

/**
 * The customer ordering app's address (apps/order), from GUEST_APP_URL. In development it defaults
 * to this machine's host on port 3001, so a phone on the same network can scan the codes too.
 * Null when it isn't set: never print a QR code that leads nowhere.
 */
export async function guestOrigin(): Promise<string | null> {
  const url = process.env.GUEST_APP_URL?.trim();
  if (url) {
    if (URL.canParse(url) && /^https?:$/.test(new URL(url).protocol)) return new URL(url).origin;
    console.error("[qr] GUEST_APP_URL is not a web address (it should look like https://order.example.com).");
    return null;
  }
  if (process.env.NODE_ENV === "production") return null;
  const host = (await headers()).get("host") ?? "localhost";
  return `http://${new URL(`http://${host}`).hostname}:${DEV_PORT}`;
}

/** Where Razorpay sends payment events. */
export const WEBHOOK_PATH = "/api/razorpay";

/** Where a screen's QR code sends guests. */
export const guestPath = (token: string) => `/q/${token}`;

/** The screen's QR code as an SVG string (black on white, for printing). */
export async function qrSvg(url: string): Promise<string> {
  return QRCode.toString(url, { type: "svg", margin: 1, errorCorrectionLevel: "M", color: { dark: "#000000", light: "#ffffff" } });
}
