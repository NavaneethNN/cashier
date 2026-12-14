import type { Metadata } from "next";
import { Suspense } from "react";
import { Clapperboard } from "lucide-react";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Sign in" };

export default function LoginPage({ searchParams }: PageProps<"/login">) {
  return (
    <main className="grid flex-1 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      {/* Brand panel: a full column on desktop, a header band on phones. */}
      <section className="relative overflow-hidden bg-slate-950 px-5 py-5 text-white lg:flex lg:flex-col lg:justify-between lg:px-12 lg:py-12">
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_20%_0%,oklch(0.55_0.16_248/0.45),transparent_55%),radial-gradient(circle_at_100%_100%,oklch(0.55_0.16_248/0.25),transparent_50%)]"
        />
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 hidden opacity-[0.07] [background-image:linear-gradient(white_1px,transparent_1px),linear-gradient(90deg,white_1px,transparent_1px)] [background-size:48px_48px] lg:block"
        />
        <div className="relative flex items-center gap-3">
          <span className="grid size-10 place-items-center rounded-lg bg-white/10 ring-1 ring-white/20">
            <Clapperboard className="size-5" aria-hidden />
          </span>
          <span className="leading-tight">
            <span className="block text-sm font-semibold tracking-[0.2em]">KG CINEMAS</span>
            <span className="block text-xs text-white/60">Operations</span>
          </span>
        </div>
        <div className="relative hidden max-w-md space-y-4 lg:block">
          <h1 className="text-4xl leading-tight font-semibold tracking-tight">Stock &amp; Cash Management</h1>
          <p className="text-base text-white/60">Stock closing, cash reconciliation and duty rosters.</p>
        </div>
        <p className="relative hidden text-xs text-white/40 lg:block">© KG Cinemas · Authorised personnel only</p>
      </section>

      <section className="flex items-start justify-center px-5 py-8 sm:items-center sm:py-12">
        <div className="w-full max-w-sm space-y-6">
          <div className="space-y-1">
            <h2 className="text-2xl font-semibold tracking-tight">Sign in</h2>
            <p className="text-sm text-muted-foreground">Stock &amp; Cash Management</p>
          </div>
          {/* Only the notice depends on the URL; the form stays in the static shell
              so it is never swapped out while someone is typing. */}
          <Suspense fallback={null}>
            <ExpiredNotice searchParams={searchParams} />
          </Suspense>
          <LoginForm />
          <p className="text-center text-xs text-muted-foreground lg:hidden">Authorised personnel only</p>
        </div>
      </section>
    </main>
  );
}

async function ExpiredNotice({ searchParams }: Pick<PageProps<"/login">, "searchParams">) {
  const { expired } = await searchParams;
  if (!expired) return null;
  return (
    <p role="status" className="rounded-lg border bg-muted px-3 py-2.5 text-sm text-muted-foreground">
      Session expired. Sign in again.
    </p>
  );
}
