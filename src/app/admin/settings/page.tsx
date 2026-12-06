import type { Metadata } from "next";
import { Suspense } from "react";
import { PageHeader } from "@/components/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { requireAdmin } from "@/lib/auth/dal";
import { getAccounts } from "@/lib/data/accounts";
import { getSections } from "@/lib/data/sections";
import { formatDateTime } from "@/lib/dates";
import { OwnPasswordForm, StaffAccountRow } from "./settings-forms";

export const metadata: Metadata = { title: "Account settings" };

export default function SettingsPage() {
  return (
    <>
      <PageHeader title="Account Settings" description="Your admin password and the shared section logins." />
      <Suspense fallback={<Skeleton className="h-96 rounded-2xl" />}>
        <Settings />
      </Suspense>
    </>
  );
}

async function Settings() {
  const session = await requireAdmin();
  const [accounts, sections] = await Promise.all([getAccounts(), getSections()]);
  const staff = accounts.filter((a) => a.role === "STAFF");
  const me = accounts.find((a) => a.id === session.userId);

  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
      <section className="space-y-4 rounded-2xl border bg-card p-4 sm:p-5">
        <div>
          <h2 className="font-semibold">Admin password</h2>
          <p className="text-sm text-muted-foreground">
            Signed in as <span className="font-mono text-foreground">{session.username}</span> · last changed{" "}
            {formatDateTime(me?.passwordChangedAt)}
          </p>
        </div>
        <OwnPasswordForm />
      </section>

      <section className="space-y-4 rounded-2xl border bg-card p-4 sm:p-5">
        <div>
          <h2 className="font-semibold">Shared section accounts</h2>
          <p className="text-sm text-muted-foreground">
            Everyone in a section shares one login. Changing its password signs out every device using it.
          </p>
        </div>
        <ul className="divide-y rounded-xl border">
          {staff.map((a) => (
            <StaffAccountRow
              key={a.id}
              account={{
                id: a.id,
                username: a.username,
                isActive: a.isActive,
                sectionName: sections.find((s) => s.id === a.sectionId)?.name ?? "—",
                passwordChangedAt: formatDateTime(a.passwordChangedAt),
              }}
            />
          ))}
        </ul>
      </section>
    </div>
  );
}
