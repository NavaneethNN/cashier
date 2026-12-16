import type { CSSProperties } from "react";
import type { Metadata } from "next";
import { Suspense } from "react";
import { BrandLogo } from "@/components/brand";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Sign in" };

/**
 * The sign-in page is plain white with neutral grey surfaces and borders (set for
 * this page only); buttons, highlights and focus rings keep the app's blue so the
 * page matches the admin and staff screens.
 */
const NEUTRAL = {
  "--background": "oklch(1 0 0)",
  "--foreground": "oklch(0.2 0 0)",
  "--card": "oklch(1 0 0)",
  "--card-foreground": "oklch(0.2 0 0)",
  "--secondary": "oklch(0.965 0 0)",
  "--secondary-foreground": "oklch(0.2 0 0)",
  "--muted": "oklch(0.965 0 0)",
  "--muted-foreground": "oklch(0.45 0 0)",
  "--accent": "oklch(0.955 0 0)",
  "--accent-foreground": "oklch(0.2 0 0)",
  "--border": "oklch(0.91 0 0)",
  "--input": "oklch(0.87 0 0)",
} as CSSProperties;

export default function LoginPage({ searchParams }: PageProps<"/login">) {
  return (
    <main style={NEUTRAL} className="flex flex-1 flex-col bg-background text-foreground">
      <div className="mx-auto flex w-full max-w-[26rem] flex-1 flex-col px-5 pt-[max(1.25rem,env(safe-area-inset-top))] pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:justify-center sm:py-12">
        {/* Logo row on phones, centred above the card on larger screens. */}
        <header className="flex items-center gap-3 sm:flex-col sm:text-center">
          <BrandLogo eager className="size-11 sm:size-16" />
          <div className="leading-tight">
            <p className="text-sm font-semibold tracking-[0.18em]">KG CINEMAS</p>
            <p className="mt-0.5 text-xs text-muted-foreground">Stock &amp; Cash Management</p>
          </div>
        </header>

        <div className="mt-7 space-y-6 sm:mt-8 sm:rounded-2xl sm:border sm:bg-card sm:p-8 sm:shadow-[0_1px_2px_rgb(0_0_0/0.04),0_12px_32px_-16px_rgb(0_0_0/0.14)]">
          <div className="space-y-1">
            <h1 className="text-2xl font-semibold tracking-tight">Sign in</h1>
            <p className="text-sm text-muted-foreground">Choose your account type to continue.</p>
          </div>
          {/* Only the notice depends on the URL; the form stays in the static shell
              so it is never swapped out while someone is typing. */}
          <Suspense fallback={null}>
            <ExpiredNotice searchParams={searchParams} />
          </Suspense>
          <LoginForm />
        </div>

        <footer className="mt-auto pt-8 text-center text-xs text-muted-foreground sm:mt-6 sm:pt-0">
          Authorised personnel only · © KG Cinemas
        </footer>
      </div>
    </main>
  );
}

async function ExpiredNotice({ searchParams }: Pick<PageProps<"/login">, "searchParams">) {
  const { expired } = await searchParams;
  if (!expired) return null;
  return (
    <p role="status" className="rounded-lg border bg-muted px-3 py-2.5 text-sm text-foreground">
      Your session expired. Please sign in again.
    </p>
  );
}
