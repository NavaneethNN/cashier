import "server-only";
import { headers } from "next/headers";
import QRCode from "qrcode";

/** The site's address as the browser reached it (https://… on Vercel). */
export async function siteOrigin(): Promise<string> {
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  return `${proto}://${host}`;
}

/** Where a screen's QR code sends guests. */
export const guestPath = (token: string) => `/q/${token}`;

/** The screen's QR code as an SVG string (black on white, for printing). */
export async function qrSvg(url: string): Promise<string> {
  return QRCode.toString(url, { type: "svg", margin: 1, errorCorrectionLevel: "M", color: { dark: "#000000", light: "#ffffff" } });
}
