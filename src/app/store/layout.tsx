import { Suspense } from "react";
import { Brand } from "@/components/brand";
import { ChangePinButton } from "@/components/change-pin";
import { LogoutButton } from "@/components/logout-button";
import { getSession } from "@/lib/auth/dal";
import { StoreNav } from "./store-nav";

/**
 * The store person's pages: Physical opening (home), Stock Closing and product Categories. Authorisation is
 * enforced by every page and action (requireStore / assertClosingEditor), not by this layout.
 */
export default function StoreLayout({ children }: LayoutProps<"/store">) {
  return (
    <div className="flex min-h-full flex-1 flex-col">
      <header data-app-header className="sticky top-0 z-30 border-b bg-card/90 px-4 pt-3 backdrop-blur">
        <div className="mx-auto flex w-full max-w-7xl items-center justify-between gap-3 pb-3">
          <Brand />
          <div className="flex items-center gap-2">
            <Suspense>
              <SignedInAs />
            </Suspense>
            <ChangePinButton />
            <LogoutButton iconOnly />
          </div>
        </div>
        <div className="mx-auto w-full max-w-7xl">
          <StoreNav />
        </div>
      </header>
      <main className="mx-auto w-full max-w-7xl flex-1 space-y-6 p-4 sm:p-6 lg:p-8">{children}</main>
    </div>
  );
}

async function SignedInAs() {
  const session = await getSession();
  if (!session) return null;
  return (
    <span className="hidden text-xs text-muted-foreground sm:inline" data-testid="signed-in-as">
      {session.fullName} · Store
    </span>
  );
}
