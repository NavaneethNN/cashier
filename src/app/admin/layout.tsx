import { Suspense } from "react";
import { Brand } from "@/components/brand";
import { ChangePinButton } from "@/components/change-pin";
import { LogoutButton } from "@/components/logout-button";
import { Skeleton } from "@/components/ui/skeleton";
import { getSession } from "@/lib/auth/dal";
import { getQrSetting } from "@/lib/data/qr-setting";
import { AdminNav } from "./nav";

/**
 * The office pages' frame. What a person may see or change is enforced by every page and
 * action (requirePermission / assertPermission), not by this layout; the menu only hides
 * what their role does not open.
 */
export default function AdminLayout({ children }: LayoutProps<"/admin">) {
  return (
    <div className="flex min-h-full flex-1">
      <aside className="sticky top-0 hidden h-dvh w-60 shrink-0 flex-col border-r bg-sidebar p-4 lg:flex print:hidden">
        <Brand className="px-1" />
        <div className="mt-8 min-h-0 flex-1 overflow-y-auto">
          <Suspense
            fallback={
              <div className="grid gap-1" aria-hidden>
                {[0, 1, 2, 3, 4, 5].map((i) => (
                  <Skeleton key={i} className="h-9 rounded-lg" />
                ))}
              </div>
            }
          >
            <RoleNav kind="sidebar" />
          </Suspense>
        </div>
        <div className="space-y-3 border-t pt-4">
          <Suspense fallback={<p className="px-1 text-xs text-muted-foreground">Signed in</p>}>
            <SignedIn />
          </Suspense>
          <LogoutButton className="[&_button]:w-full" />
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header data-app-header className="sticky top-0 z-30 border-b bg-card/90 px-4 pt-3 backdrop-blur lg:hidden print:hidden">
          <div className="mb-3 flex items-center justify-between gap-2">
            <Brand />
            <div className="flex items-center gap-2">
              <Suspense>
                <OwnPin />
              </Suspense>
              <LogoutButton iconOnly />
            </div>
          </div>
          <Suspense fallback={<div className="h-10" aria-hidden />}>
            <RoleNav kind="mobile" />
          </Suspense>
        </header>
        <main className="mx-auto w-full max-w-7xl flex-1 space-y-6 p-4 sm:p-6 lg:p-8">{children}</main>
      </div>
    </div>
  );
}

async function RoleNav({ kind }: { kind: "sidebar" | "mobile" }) {
  const session = await getSession();
  if (!session) return null;
  const qr = await getQrSetting();
  return <AdminNav access={session.access} kind={kind} qrOn={qr.enabled} />;
}

/** Who is signed in, their role, and (for people with a PIN) changing it. */
async function SignedIn() {
  const session = await getSession();
  if (!session) return null;
  return (
    <>
      <p className="px-1 text-xs text-muted-foreground">
        Signed in as{" "}
        <span className="font-medium text-foreground" data-testid="signed-in-as">
          {session.passwordLogin ? session.username : session.fullName} <span className="font-normal text-muted-foreground">· {session.roleName}</span>
        </span>
      </p>
      {!session.passwordLogin && (
        <div className="[&_button]:w-full">
          <ChangePinButton labelled />
        </div>
      )}
    </>
  );
}

async function OwnPin() {
  const session = await getSession();
  return session && !session.passwordLogin ? <ChangePinButton /> : null;
}
