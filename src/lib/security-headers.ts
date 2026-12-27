/**
 * Response headers for every page and route (next.config.ts). Pure, so tests can check them.
 *
 * The Content-Security-Policy keeps the browser to this site's own scripts, styles, images and
 * connections, and stops other sites framing the app or forms posting elsewhere. Scripts still
 * allow 'unsafe-inline': Next.js puts inline scripts in prerendered pages, and nonces don't work
 * with cached and partly prerendered pages (cacheComponents, partialPrefetching). React escapes
 * everything the app shows, and the app uses no dangerouslySetInnerHTML, so this policy is a
 * second line of defence rather than the first.
 */
export function contentSecurityPolicy({ dev = false, preview = false }: { dev?: boolean; preview?: boolean } = {}): string {
  // Vercel's preview toolbar (comments on preview deployments only).
  const toolbar = preview ? " https://vercel.live" : "";
  const directives = [
    "default-src 'self'",
    `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ""}${toolbar}`,
    `style-src 'self' 'unsafe-inline'${toolbar}`,
    // Voucher photos are previewed from blob: URLs before upload.
    `img-src 'self' data: blob:${preview ? " https://vercel.live https://vercel.com" : ""}`,
    `font-src 'self' data:${preview ? " https://vercel.live https://assets.vercel.com" : ""}`,
    `connect-src 'self'${dev ? " ws: wss:" : ""}${preview ? " https://vercel.live wss://ws-us3.pusher.com" : ""}`,
    "media-src 'self' blob:",
    "worker-src 'self' blob:",
    `frame-src ${preview ? "https://vercel.live" : "'none'"}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    ...(dev ? [] : ["upgrade-insecure-requests"]),
  ];
  return directives.join("; ");
}

export function securityHeaders(options: { dev?: boolean; preview?: boolean } = {}): { key: string; value: string }[] {
  return [
    { key: "Content-Security-Policy", value: contentSecurityPolicy(options) },
    { key: "X-Frame-Options", value: "DENY" },
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    // The camera is used only by the voucher photo screen on this site.
    { key: "Permissions-Policy", value: "camera=(self), microphone=(), geolocation=(), payment=(), usb=()" },
    { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
    { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
    { key: "Cross-Origin-Resource-Policy", value: "same-origin" },
  ];
}
