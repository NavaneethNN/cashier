import type { NextConfig } from "next";

const securityHeaders = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  // The camera is used only by the voucher photo screen on this site.
  { key: "Permissions-Policy", value: "camera=(self), microphone=(), geolocation=()" },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
];

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  poweredByHeader: false,
  // Read in client code too (shift screens): inlined at build time so browser and server agree.
  env: { BUSINESS_DAY_START_HOUR: process.env.BUSINESS_DAY_START_HOUR || "6" },
  // Stock Reports became the Staff counts tab of Stock Closing: old links and bookmarks still open.
  async redirects() {
    return [
      { source: "/admin/reports", destination: "/admin/closing?sheet=counts", permanent: false },
      { source: "/admin/reports/:entryId", destination: "/admin/closing/counts/:entryId", permanent: false },
    ];
  },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
