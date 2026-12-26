/**
 * CSRF guard for cookie-signed-in route handlers that change data (POST). Server actions
 * get the same check from Next.js; route handlers don't, so each POST handler calls this
 * on top of the SameSite=Lax session cookie.
 *
 * The request must say it comes from this site: its Origin header names this host, or,
 * when a browser sends no Origin, its Sec-Fetch-Site header says "same-origin".
 * Anything else (another site, or no browser signal at all) is refused.
 */
export function isSameOrigin(headers: Headers): boolean {
  const host = headers.get("x-forwarded-host") ?? headers.get("host");
  if (!host) return false;
  const origin = headers.get("origin");
  if (origin) {
    if (origin === "null") return false;
    try {
      return new URL(origin).host === host;
    } catch {
      return false;
    }
  }
  return headers.get("sec-fetch-site") === "same-origin";
}
