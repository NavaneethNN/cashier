import type { Metadata, Viewport } from "next";
import { Figtree, Noto_Sans_Tamil } from "next/font/google";
import { Suspense } from "react";
import { getTestMode } from "@kg/core/test-mode";
import { TestModeStrip } from "@kg/ui/test-mode-strip";
import "@kg/ui/globals.css";
import "./styles/theme.css";
import "./styles/surfaces.css";
import "./styles/motion.css";
import "./styles/sheets.css";
import "./styles/offer.css";
import "./styles/spend-goal.css";

/*
 * One font per language, each picked on its own merits (styles/theme.css puts them in one stack).
 * - English: Figtree, a clean, friendly geometric sans made for apps: round letters, a large x-height and
 *   clear figures, so names and prices read at a glance on a dim phone. One family, set apart by weight.
 *   Rounder type was liked more and read as easier (Velasco et al., 2015).
 *   Latin-ext is there for the rupee sign: every price needs it, so it is fetched with the page, not after it.
 * - Tamil: Noto Sans Tamil, Google's Tamil sans, familiar from Android, with weights that match Figtree's.
 *   The browser takes its glyphs only for Tamil letters, and downloads it only when Tamil is on the page:
 *   not fetched ahead (no preload), so a phone on weak data doesn't spend 50 KB on letters the page doesn't show.
 */
const english = Figtree({ variable: "--font-english", subsets: ["latin", "latin-ext"], display: "swap" });
const tamil = Noto_Sans_Tamil({ variable: "--font-tamil", subsets: ["tamil"], display: "swap", preload: false });

export const metadata: Metadata = {
  title: { default: "Order to your seat · KG Cinemas", template: "%s · KG Cinemas" },
  description: "Order snacks to your seat at KG Cinemas.",
  robots: { index: false, follow: false },
};

// Matches --background in styles/theme.css, so the phone's bars stay dark too.
export const viewport: Viewport = { themeColor: "#0e0d0c", colorScheme: "dark", width: "device-width", initialScale: 1, interactiveWidget: "resizes-content" };

/** Guest pages (no sign-in): a phone-sized column, always dark (styles/theme.css) for use inside the auditorium. */
export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en-IN" className={`${english.variable} ${tamil.variable} dark h-full antialiased`}>
      <body className="flex min-h-full flex-col">
        <Suspense fallback={null}>
          <TestMode />
        </Suspense>
        {/* One phone-wide column. Pages set their own side margins, so rails of cards can run to the screen's edges. */}
        <div className="relative isolate flex flex-1 flex-col overflow-x-clip">
          <div className="mx-auto flex w-full max-w-xl flex-1 flex-col pb-32">{children}</div>
        </div>
      </body>
    </html>
  );
}

async function TestMode() {
  return (await getTestMode()).enabled ? <TestModeStrip>Test mode · entries are not recorded as live data</TestModeStrip> : null;
}
