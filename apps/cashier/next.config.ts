import type { NextConfig } from "next";
import { devOrigins } from "@kg/config/dev-origins";
import "@kg/config/env";
import { securityHeaders } from "@kg/config/security-headers";

const headers = securityHeaders({
  dev: process.env.NODE_ENV !== "production",
  preview: process.env.VERCEL_ENV === "preview",
  // Kitchen tickets on USB receipt printers.
  usb: true,
});

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  poweredByHeader: false,
  // Testing on a phone over Wi-Fi.
  allowedDevOrigins: process.env.NODE_ENV === "production" ? undefined : devOrigins(),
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
    return [{ source: "/:path*", headers }];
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
