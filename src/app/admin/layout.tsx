import { Brand } from "@/components/brand";
import { LogoutButton } from "@/components/logout-button";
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
          <SidebarNav />
        </div>
        <div className="space-y-3 border-t pt-4">
          <p className="px-1 text-xs text-muted-foreground">
            Signed in as <span className="font-medium text-foreground">admin</span>
          </p>
          <LogoutButton className="[&_button]:w-full" />
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 border-b bg-background/90 px-4 pt-3 backdrop-blur lg:hidden">
          <div className="mb-3 flex items-center justify-between">
            <Brand />
            <LogoutButton iconOnly />
          </div>
          <MobileNav />
        </header>
        <main className="mx-auto w-full max-w-7xl flex-1 space-y-6 p-4 sm:p-6 lg:p-8">{children}</main>
      </div>
    </div>
  );
}
