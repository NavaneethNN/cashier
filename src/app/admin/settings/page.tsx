import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { PageHeader } from "@/components/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { requireAdmin } from "@/lib/auth/dal";
import { getAdminPasswordChangedAt } from "@/lib/data/accounts";
import { getCashLockApproval } from "@/lib/data/cash";
import { formatDateTime } from "@/lib/dates";
import { CashLockApprovalSwitch, OwnPasswordForm } from "./settings-forms";

export const metadata: Metadata = { title: "Settings" };

export default function SettingsPage() {
  return (
    <>
      <PageHeader title="Settings" description="How cash is locked, and your admin password." />
      <Suspense fallback={<Skeleton className="h-96 rounded-2xl" />}>
        <Settings />
      </Suspense>
    </>
  );
}

async function Settings() {
  const session = await requireAdmin();
  const [changedAt, approval] = await Promise.all([getAdminPasswordChangedAt(session.userId), getCashLockApproval()]);

  return (
    <div className="max-w-xl space-y-4">
      <section className="space-y-3 rounded-2xl border bg-card p-4 sm:p-5" data-testid="cash-lock-setting">
        <div>
          <h2 className="font-semibold">Cash & card</h2>
          <p className="text-sm text-muted-foreground">
            A correction to someone&apos;s figures always needs their approval. This decides whether locking needs their OK too.
          </p>
        </div>
        <CashLockApprovalSwitch enabled={approval.enabled} />
        {approval.since && (
          <p className="text-xs text-muted-foreground">
            Turned {approval.enabled ? "on" : "off"} {formatDateTime(new Date(approval.since))}
            {approval.byName ? ` by ${approval.byName}` : ""}.
          </p>
        )}
      </section>
      <section className="space-y-4 rounded-2xl border bg-card p-4 sm:p-5">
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
    </div>
  );
}
