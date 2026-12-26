import type { Metadata } from "next";
import { Suspense } from "react";
import { PageHeader } from "@/components/page-header";
import { FormSkeleton } from "@/components/skeletons";
import { AreaLink, PermitProvider } from "@/components/permit";
import { requirePermission } from "@/lib/auth/dal";
import { getAdminPasswordChangedAt } from "@/lib/data/accounts";
import { getCashLockApproval, getVoucherPhotoSetting } from "@/lib/data/cash";
import { getChangeCashSetting } from "@/lib/data/change-cash";
import { getQrSetting } from "@/lib/data/qr-setting";
import { getEveningGate } from "@/lib/data/evening-gate";
import { formatDateTime, getBusinessDate } from "@/lib/dates";
import { ChangePinButton } from "@/components/change-pin";
import { getOperationMode } from "@/lib/data/openings";
import { EveningGateSetting } from "./evening-gate-setting";
import { CashLockApprovalSwitch, ChangeCashSwitch, OperationModePicker, OwnPasswordForm, QrOptionsForm, QrOrderingSwitch, VoucherPhotoSwitch } from "./settings-forms";

export const metadata: Metadata = { title: "Settings" };

export default function SettingsPage() {
  return (
    <>
      <PageHeader title="Settings" />
      <Suspense fallback={<FormSkeleton />}>
        <Settings />
      </Suspense>
    </>
  );
}

async function Settings() {
  const session = await requirePermission("settings");
  const today = getBusinessDate();
  const [changedAt, approval, operation, gate, changeCash, voucherPhoto, qr] = await Promise.all([
    getAdminPasswordChangedAt(session.userId),
    getCashLockApproval(),
    getOperationMode(),
    getEveningGate(today),
    getChangeCashSetting(),
    getVoucherPhotoSetting(),
    getQrSetting(),
  ]);

  return (
    <PermitProvider access={session.access} area="settings">
    <div className="max-w-xl space-y-4">
      <section className="space-y-3 rounded-2xl border bg-card p-4 sm:p-5" data-testid="operation-mode-setting">
        <div>
          <h2 className="font-semibold">Stock operation</h2>
          <p className="text-sm text-muted-foreground">How the physical opening carries forward, and which shift the Prev. shift difference comes from.</p>
        </div>
        <OperationModePicker mode={operation.mode} />
        <p className="text-xs text-muted-foreground">
          A change applies from today&apos;s business date; earlier days keep the operation they had.
          {operation.since && (
            <>
              {" "}
              Last changed {formatDateTime(new Date(operation.since))}
              {operation.byName ? ` by ${operation.byName}` : ""}
              {operation.from ? `, in use from ${operation.from.split("-").reverse().join("-")}` : ""}.
            </>
          )}
        </p>
        <p className="text-xs text-muted-foreground">
          In Operation 2, which products are common to both shifts and which are separate per shift is set in{" "}
          <AreaLink area="opening" href="/admin/opening" className="underline underline-offset-2">
            Physical Opening → Shift products
          </AreaLink>
          .
        </p>
      </section>
      <section className="space-y-3 rounded-2xl border bg-card p-4 sm:p-5" data-testid="evening-gate-setting">
        <div>
          <h2 className="font-semibold">Evening closing</h2>
          <p className="text-sm text-muted-foreground">Opens for staff once every section&apos;s morning closing is submitted.</p>
        </div>
        <EveningGateSetting businessDate={today} gate={gate} />
      </section>
      <section className="space-y-3 rounded-2xl border bg-card p-4 sm:p-5" data-testid="cash-lock-setting">
        <h2 className="font-semibold">Cash & card</h2>
        <CashLockApprovalSwitch enabled={approval.enabled} />
        {approval.since && (
          <p className="text-xs text-muted-foreground">
            Last changed {formatDateTime(new Date(approval.since))}
            {approval.byName ? ` by ${approval.byName}` : ""}
          </p>
        )}
        <ChangeCashSwitch enabled={changeCash.enabled} />
        {changeCash.since && (
          <p className="text-xs text-muted-foreground" data-testid="change-cash-changed">
            Last changed {formatDateTime(new Date(changeCash.since))}
            {changeCash.byName ? ` by ${changeCash.byName}` : ""}
          </p>
        )}
        <VoucherPhotoSwitch enabled={voucherPhoto.enabled} />
        {voucherPhoto.since && (
          <p className="text-xs text-muted-foreground" data-testid="voucher-photo-changed">
            Last changed {formatDateTime(new Date(voucherPhoto.since))}
            {voucherPhoto.byName ? ` by ${voucherPhoto.byName}` : ""}
          </p>
        )}
      </section>
      <section className="space-y-3 rounded-2xl border bg-card p-4 sm:p-5" data-testid="qr-setting">
        <div>
          <h2 className="font-semibold">QR ordering</h2>
          <p className="text-sm text-muted-foreground">Guests scan their screen&apos;s QR code and order from their seat. Being set up: nothing changes for staff while it is off.</p>
        </div>
        <QrOrderingSwitch enabled={qr.enabled} />
        {qr.enabled && <QrOptionsForm setting={qr} />}
        {qr.since && (
          <p className="text-xs text-muted-foreground" data-testid="qr-setting-changed">
            Last changed {formatDateTime(new Date(qr.since))}
            {qr.byName ? ` by ${qr.byName}` : ""}
          </p>
        )}
      </section>
      {!session.passwordLogin ? (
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
    </PermitProvider>
  );
}
