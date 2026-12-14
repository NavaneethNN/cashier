import type { Metadata } from "next";
import { Suspense } from "react";
import { PageHeader } from "@/components/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { requireAdmin } from "@/lib/auth/dal";
import { getAdminPasswordChangedAt } from "@/lib/data/accounts";
import { getCashLockApproval } from "@/lib/data/cash";
import { formatDateTime } from "@/lib/dates";
import { ChangePinButton } from "@/components/change-pin";
import { CashLockApprovalSwitch, OwnPasswordForm } from "./settings-forms";

export const metadata: Metadata = { title: "Settings" };

export default function SettingsPage() {
  return (
    <>
      <PageHeader title="Settings" />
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
        <h2 className="font-semibold">Cash & card</h2>
        <CashLockApprovalSwitch enabled={approval.enabled} />
        {approval.since && (
          <p className="text-xs text-muted-foreground">
            Last changed {formatDateTime(new Date(approval.since))}
            {approval.byName ? ` by ${approval.byName}` : ""}
          </p>
        )}
      </section>
      {session.role === "DUTY_OFFICER" ? (
        <section className="space-y-3 rounded-2xl border bg-card p-4 sm:p-5" data-testid="own-pin">
          <div>
            <h2 className="font-semibold">Your PIN</h2>
            <p className="text-sm text-muted-foreground">
              {session.fullName} · Staff ID <span className="font-mono text-foreground">{session.username}</span> · last changed{" "}
              {formatDateTime(changedAt)}
            </p>
          </div>
          <ChangePinButton labelled />
        </section>
      ) : (
      <section className="space-y-4 rounded-2xl border bg-card p-4 sm:p-5">
        <div>
          <h2 className="font-semibold">Admin password</h2>
          <p className="text-sm text-muted-foreground">
            <span className="font-mono text-foreground">{session.username}</span> · last changed{" "}
            {formatDateTime(changedAt)}
          </p>
        </div>
        <OwnPasswordForm />
      </section>
      )}
    </div>
  );
}
