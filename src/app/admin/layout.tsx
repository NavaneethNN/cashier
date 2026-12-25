import { Suspense } from "react";
import { Brand } from "@/components/brand";
import { LogoutButton } from "@/components/logout-button";
import { getSession } from "@/lib/auth/dal";
import { MobileNav, SidebarNav } from "./nav";

/**
 * Static admin chrome. Authorisation is enforced by every page and action
 * (requireAdmin / assertAdmin), not by this layout.
 */
export default function AdminLayout({ children }: LayoutProps<"/admin">) {
  return (
    <div className="flex min-h-full flex-1">
      <aside className="sticky top-0 hidden h-dvh w-60 shrink-0 flex-col border-r bg-sidebar p-4 lg:flex">
        <Brand className="px-1" />
        <div className="mt-8 flex-1">
          <Suspense fallback={<SidebarNav />}>
            <RoleNav kind="sidebar" />
          </Suspense>
        </div>
        <div className="space-y-3 border-t pt-4">
          <p className="px-1 text-xs text-muted-foreground">
            Signed in as{" "}
            <Suspense fallback={<span className="font-medium text-foreground">…</span>}>
              <SignedInAs />
            </Suspense>
          </p>
          <LogoutButton className="[&_button]:w-full" />
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header data-app-header className="sticky top-0 z-30 border-b bg-card/90 px-4 pt-3 backdrop-blur lg:hidden">
          <div className="mb-3 flex items-center justify-between">
            <Brand />
            <LogoutButton iconOnly />
          </div>
          <Suspense fallback={<MobileNav />}>
            <RoleNav kind="mobile" />
          </Suspense>
        </header>
        <main className="mx-auto w-full max-w-7xl flex-1 space-y-6 p-4 sm:p-6 lg:p-8">{children}</main>
      </div>
    </div>
  );
}

/** The nav, with "My Cash" for a duty officer (they declare their own cash). */
async function RoleNav({ kind }: { kind: "sidebar" | "mobile" }) {
  const officer = (await getSession())?.role === "DUTY_OFFICER";
  return kind === "sidebar" ? <SidebarNav officer={officer} /> : <MobileNav officer={officer} />;
}

/** The admin, or the duty officer by name. */
async function SignedInAs() {
  const session = await getSession();
  if (session?.role === "DUTY_OFFICER")
    return (
      <span className="font-medium text-foreground" data-testid="signed-in-as">
        {session.fullName} <span className="font-normal text-muted-foreground">· Duty officer</span>
      </span>
    );
  return (
    <span className="font-medium text-foreground" data-testid="signed-in-as">
      admin
    </span>
  );
}
