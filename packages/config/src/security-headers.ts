/**
 * Response headers for every page and route of both apps (their next.config.ts). Pure, so tests can check them.
 *
 * The Content-Security-Policy keeps the browser to this site's own scripts, styles, images and
 * connections, and stops other sites framing the app or forms posting elsewhere. Scripts still
 * allow 'unsafe-inline': Next.js puts inline scripts in prerendered pages, and nonces don't work
 * with cached and partly prerendered pages (cacheComponents, partialPrefetching). React escapes
 * everything the apps show (the only raw HTML is the QR code image the server draws itself), so
 * this policy is a second line of defence rather than the first.
 *
 * The customer ordering app passes `razorpay`: it alone may load Razorpay Checkout, which runs from
 * Razorpay's own domains in a frame and opens bank pages in a pop-up. The cashier app passes `usb`:
 * the Orders screen prints tickets on USB receipt printers.
 */
const RAZORPAY = "https://*.razorpay.com";

type HeaderOptions = { dev?: boolean; preview?: boolean; razorpay?: boolean; usb?: boolean };

export function contentSecurityPolicy({ dev = false, preview = false, razorpay = false }: HeaderOptions = {}): string {
  // Vercel's preview toolbar (comments on preview deployments only).
  const toolbar = preview ? " https://vercel.live" : "";
  const pay = razorpay ? ` ${RAZORPAY}` : "";
  const frames = `${preview ? " https://vercel.live" : ""}${pay}`.trim();
  const directives = [
    "default-src 'self'",
    `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ""}${toolbar}${pay}`,
    `style-src 'self' 'unsafe-inline'${toolbar}${pay}`,
    // Voucher photos are previewed from blob: URLs before upload.
    `img-src 'self' data: blob:${preview ? " https://vercel.live https://vercel.com" : ""}${pay}`,
    `font-src 'self' data:${preview ? " https://vercel.live https://assets.vercel.com" : ""}${pay}`,
    `connect-src 'self'${dev ? " ws: wss:" : ""}${preview ? " https://vercel.live wss://ws-us3.pusher.com" : ""}${pay}`,
    "media-src 'self' blob:",
    "worker-src 'self' blob:",
    `frame-src ${frames || "'none'"}`,
    "object-src 'none'",
    "base-uri 'self'",
    `form-action 'self'${pay}`,
    "frame-ancestors 'none'",
    ...(dev ? [] : ["upgrade-insecure-requests"]),
  ];
  return directives.join("; ");
}

export function securityHeaders(options: HeaderOptions = {}): { key: string; value: string }[] {
  return [
    { key: "Content-Security-Policy", value: contentSecurityPolicy(options) },
    { key: "X-Frame-Options", value: "DENY" },
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    // The camera is used only by the voucher photo screen on this site.
    {
      key: "Permissions-Policy",
      value: `camera=(self), microphone=(), geolocation=(), payment=${options.razorpay ? `(self "${RAZORPAY}")` : "()"}, usb=${options.usb ? "(self)" : "()"}`,
    },
    { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
    { key: "Cross-Origin-Opener-Policy", value: options.razorpay ? "same-origin-allow-popups" : "same-origin" },
    { key: "Cross-Origin-Resource-Policy", value: "same-origin" },
  ];
}
