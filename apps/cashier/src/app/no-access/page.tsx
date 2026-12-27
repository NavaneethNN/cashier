import type { Metadata } from "next";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { ShieldAlert } from "lucide-react";
import { AutoRefresh } from "@/components/auto-refresh";
import { Brand } from "@/components/brand";
import { LogoutButton } from "@/components/logout-button";
import { MyCashBanner } from "@/components/my-cash-banner";
import { requireSession, sessionHome } from "@/lib/auth/dal";
import { NO_ACCESS_PATH } from "@/lib/permissions";

export const metadata: Metadata = { title: "No access yet" };

/** Where someone lands whose role opens nothing. Moves on by itself once the role is given something. */
export default function NoAccessPage() {
  return (
    <div className="flex flex-1 flex-col">
      <header className="border-b bg-card">
        <div className="mx-auto flex h-16 max-w-3xl items-center justify-between gap-3 px-4">
          <Brand />
          <LogoutButton iconOnly />
        </div>
      </header>
      <main className="mx-auto w-full max-w-3xl flex-1 space-y-5 px-4 py-8">
        <Suspense>
          <NoAccess />
        </Suspense>
      </main>
    </div>
  );
}

async function NoAccess() {
  const session = await requireSession();
  const home = sessionHome(session);
  if (home !== NO_ACCESS_PATH) redirect(home);
  return (
    <>
      <AutoRefresh seconds={30} />
      <MyCashBanner session={session} />
      <div className="flex items-start gap-3 rounded-2xl border border-dashed p-5" data-testid="no-access">
        <ShieldAlert className="mt-0.5 size-6 shrink-0 text-muted-foreground" />
        <div>
          <h1 className="font-medium">Nothing is open for you yet</h1>
          <p className="text-sm text-muted-foreground">
            You are signed in as {session.fullName}, and your role ({session.roleName}) has no access to any page. Ask a super admin to change it.
          </p>
        </div>
      </div>
    </>
  );
}
