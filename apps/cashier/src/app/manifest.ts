import type { MetadataRoute } from "next";

/** Lets phones add the app to the home screen with the KG Cinemas logo. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "KG Cinemas Operations Management",
    short_name: "KG Cinemas",
    description: "Stock, cash, duty rosters and QR ordering for KG Cinemas.",
    start_url: "/",
    display: "standalone",
    background_color: "#ffffff",
    theme_color: "#ffffff",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/maskable-192.png", sizes: "192x192", type: "image/png", purpose: "maskable" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
