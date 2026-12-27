import type { NextConfig } from "next";
import { devOrigins } from "@kg/config/dev-origins";
import "@kg/config/env";
import { securityHeaders } from "@kg/config/security-headers";

const headers = securityHeaders({
  dev: process.env.NODE_ENV !== "production",
  preview: process.env.VERCEL_ENV === "preview",
  // Guests pay with Razorpay Checkout.
  razorpay: true,
});

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  poweredByHeader: false,
  // Testing on a phone over Wi-Fi.
  allowedDevOrigins: process.env.NODE_ENV === "production" ? undefined : devOrigins(),
  // The same business day as the cashier app: set the same value in both.
  env: { BUSINESS_DAY_START_HOUR: process.env.BUSINESS_DAY_START_HOUR || "6" },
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
