import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { PageHeader } from "@/components/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { requireAdmin } from "@/lib/auth/dal";
import { getAdminPasswordChangedAt } from "@/lib/data/accounts";
import { formatDateTime } from "@/lib/dates";
import { OwnPasswordForm } from "./settings-forms";

export const metadata: Metadata = { title: "Account settings" };

export default function SettingsPage() {
  return (
    <>
      <PageHeader title="Account Settings" description="Your admin password." />
      <Suspense fallback={<Skeleton className="h-96 rounded-2xl" />}>
        <Settings />
      </Suspense>
    </>
  );
}

async function Settings() {
  const session = await requireAdmin();
  const changedAt = await getAdminPasswordChangedAt(session.userId);

  return (
    <section className="max-w-xl space-y-4 rounded-2xl border bg-card p-4 sm:p-5">
      <div>
        <h2 className="font-semibold">Admin password</h2>
        <p className="text-sm text-muted-foreground">
          Signed in as <span className="font-mono text-foreground">{session.username}</span> · last changed{" "}
          {formatDateTime(changedAt)}
        </p>
      </div>
      <OwnPasswordForm />
      <p className="border-t pt-3 text-xs text-muted-foreground">
        Staff sign in with their own Staff ID and PIN. Manage them in{" "}
        <Link href="/admin/staff" className="text-primary hover:underline">
          Staff
        </Link>
        .
      </p>
    </section>
  );
}
