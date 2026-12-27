import type { NextConfig } from "next";
import { securityHeaders } from "./src/lib/security-headers";

const headerOptions = {
  dev: process.env.NODE_ENV !== "production",
  preview: process.env.VERCEL_ENV === "preview",
};

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  poweredByHeader: false,
  // Loaded by Node at run time, not bundled: exceljs's file reader (unused here; the app only writes
  // workbooks) pulls in unzipper, whose optional S3 support would otherwise break the bundle.
  serverExternalPackages: ["exceljs"],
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
    return [
      { source: "/:path*", headers: securityHeaders(headerOptions) },
      // Guest QR ordering takes payments with Razorpay Checkout. The last match wins for the same header.
      { source: "/q/:path*", headers: securityHeaders({ ...headerOptions, guest: true }) },
    ];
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
