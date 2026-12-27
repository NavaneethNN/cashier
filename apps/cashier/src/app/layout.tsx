import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { Suspense } from "react";
import { NavigationProgress } from "@/components/navigation-progress";
import { TestModeBanner } from "@/components/test-mode-banner";
import { Toaster } from "@/components/toaster";
import "@kg/ui/globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: { default: "KG Cinemas — Stock Management System", template: "%s · KG Cinemas" },
  description: "Daily opening and closing stock counts for KG Cinemas (Gold, Lobby, Kitchen, Lounge).",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  themeColor: "#ffffff",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en-IN" className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col">
        <NavigationProgress />
        <Suspense fallback={null}>
          <TestModeBanner />
        </Suspense>
        {children}
        <Toaster />
      </body>
    </html>
  );
}
