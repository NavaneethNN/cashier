import type { Metadata, Viewport } from "next";
import { Geist } from "next/font/google";
import { Suspense } from "react";
import { getTestMode } from "@kg/core/test-mode";
import { TestModeStrip } from "@kg/ui/test-mode-strip";
import "@kg/ui/globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });

export const metadata: Metadata = {
  title: { default: "Order to your seat · KG Cinemas", template: "%s · KG Cinemas" },
  description: "Order snacks to your seat at KG Cinemas.",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = { themeColor: "#ffffff", width: "device-width", initialScale: 1 };

/** Guest pages (no sign-in): a phone-sized column. */
export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en-IN" className={`${geistSans.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col">
        <Suspense fallback={null}>
          <TestMode />
        </Suspense>
        <div className="mx-auto flex w-full max-w-lg flex-1 flex-col px-4 py-4 pb-28">{children}</div>
      </body>
    </html>
  );
}

async function TestMode() {
  return (await getTestMode()).enabled ? <TestModeStrip>Test mode · entries are not recorded as live data</TestModeStrip> : null;
}
