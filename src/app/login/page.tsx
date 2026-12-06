import type { Metadata } from "next";
import { Suspense } from "react";
import { Brand } from "@/components/brand";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Sign in" };

export default function LoginPage({ searchParams }: PageProps<"/login">) {
  return (
    <main className="relative flex flex-1 items-center justify-center overflow-hidden px-4 py-10">
      {/* Marquee glow */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 top-0 h-72 bg-[radial-gradient(ellipse_at_top,oklch(0.82_0.14_82/0.18),transparent_70%)]"
      />
      <div className="relative w-full max-w-sm space-y-8">
        <div className="flex flex-col items-center gap-4 text-center">
          <Brand compact className="scale-125" />
          <div className="space-y-1">
            <p className="text-sm font-semibold tracking-[0.3em] text-primary">KG CINEMAS</p>
            <h1 className="text-2xl font-semibold tracking-tight">Stock Management System</h1>
            <p className="text-sm text-muted-foreground">Sign in with your section or admin account.</p>
          </div>
        </div>
        <div className="rounded-2xl border bg-card p-6 shadow-2xl shadow-black/40">
          {/* Only the notice depends on the URL; the form stays in the static shell
              so it is never swapped out while someone is typing. */}
          <Suspense fallback={null}>
            <ExpiredNotice searchParams={searchParams} />
          </Suspense>
          <LoginForm />
        </div>
        <p className="text-center text-xs text-muted-foreground">Authorised staff only. Activity is logged.</p>
      </div>
    </main>
  );
}

async function ExpiredNotice({ searchParams }: Pick<PageProps<"/login">, "searchParams">) {
  const { expired } = await searchParams;
  if (!expired) return null;
  return (
    <p role="status" className="mb-5 rounded-lg border bg-muted p-3 text-sm text-muted-foreground">
      Your session has ended. Please sign in again.
    </p>
  );
}
