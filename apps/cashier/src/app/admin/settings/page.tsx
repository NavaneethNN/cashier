import type { Metadata } from "next";
import { Suspense } from "react";
import { PageHeader } from "@/components/page-header";
import { FormSkeleton } from "@/components/skeletons";
import { AreaLink, PermitProvider } from "@/components/permit";
import { requirePermission } from "@/lib/auth/dal";
import { canSetCashRules } from "@/lib/permissions";
import { getAdminPasswordChangedAt } from "@/lib/data/accounts";
import { getCashLockApproval, getVoucherPhotoSetting } from "@/lib/data/cash";
import { getChangeCashSetting } from "@/lib/data/change-cash";
import { getQrSetting } from "@kg/qr/qr-setting";
import { getEveningGate } from "@/lib/data/evening-gate";
import { getClosingColumns } from "@/lib/data/closing-columns";
import { formatDateTime, getBusinessDate } from "@kg/core/dates";
import { ChangePinButton } from "@/components/change-pin";
import { getOperationMode } from "@/lib/data/openings";
import { EveningGateSetting } from "./evening-gate-setting";
import { one } from "@/lib/search-params";
import { QrOptionsForm } from "./qr-options";
import { SettingGroup, SettingNote, SettingRow } from "./setting-layout";
import {
  CashLockApprovalSwitch,
  ChangeCashSwitch,
  ClosingColumnSwitches,
  OperationModePicker,
  OwnPasswordForm,
  QrOrderingSwitch,
  VoucherPhotoSwitch,
} from "./settings-forms";
import { activeSections } from "@kg/qr/section-people";
import { SettingsTabs } from "./settings-tabs";
import { settingsTab } from "./tab-names";

export const metadata: Metadata = { title: "Settings" };

export default function SettingsPage({ searchParams }: PageProps<"/admin/settings">) {
  return (
    <>
      <PageHeader title="Settings" description="How stock, cash and QR ordering work, and your own sign-in." />
      <Suspense fallback={<FormSkeleton className="max-w-5xl" />}>
        <Settings searchParams={searchParams} />
      </Suspense>
    </>
  );
}

/** When a setting was last changed, and by whom. */
function Changed({ at, by, more, testId }: { at: string | null | undefined; by: string | null | undefined; more?: string; testId?: string }) {
  if (!at) return null;
  return (
    <span className="mt-1 block text-xs text-muted-foreground" data-testid={testId}>
      Last changed {formatDateTime(new Date(at))}
      {by ? ` by ${by}` : ""}
      {more}
    </span>
  );
}

async function Settings({ searchParams }: Pick<PageProps<"/admin/settings">, "searchParams">) {
  const session = await requirePermission("settings");
  const today = getBusinessDate();
  const [changedAt, approval, operation, gate, changeCash, voucherPhoto, qr, qrSectionList, closingColumns, sp] = await Promise.all([
    getAdminPasswordChangedAt(session.userId),
    getCashLockApproval(),
    getOperationMode(),
    getEveningGate(today),
    getChangeCashSetting(),
    getVoucherPhotoSetting(),
    getQrSetting(),
    activeSections(),
    getClosingColumns(),
    searchParams,
  ]);

  const stock = (
    <>
      <SettingGroup
        title="Stock operation"
        description="How the physical opening carries forward, and which shift the Prev. shift difference comes from."
        testId="operation-mode-setting"
      >
        <OperationModePicker mode={operation.mode} />
        <SettingNote>
          <p>A change applies from today&apos;s business date; earlier days keep the operation they had.</p>
          <p>
            In Operation 2, which products are common to both shifts and which are separate per shift is set in{" "}
            <AreaLink area="opening" href="/admin/opening" className="underline underline-offset-2">
              Physical Opening → Shift products
            </AreaLink>
            .
          </p>
          <Changed at={operation.since} by={operation.byName} more={operation.from ? `, in use from ${operation.from.split("-").reverse().join("-")}` : ""} />
        </SettingNote>
      </SettingGroup>
      <SettingGroup title="Evening closing" description="Opens for staff once every section's morning closing is submitted." testId="evening-gate-setting">
        <EveningGateSetting businessDate={today} gate={gate} />
      </SettingGroup>
      <SettingGroup
        title="Closing sheet columns"
        description="Columns of the Stock Closing table that were never used. Turn one on to show it on every sheet."
        changed={<Changed at={closingColumns.since} by={closingColumns.byName} testId="closing-columns-changed" />}
        testId="closing-columns-setting"
      >
        <ClosingColumnSwitches shown={closingColumns.shown} />
        <SettingNote>
          <p>A hidden column still shows on any sheet that has a figure in it. Totals, variances and the downloaded sheet stay the same either way.</p>
        </SettingNote>
      </SettingGroup>
    </>
  );

  const cashRules = canSetCashRules(session.access);
  const cash = (
    <SettingGroup title="Cash & card" description="How staff declare their cash and how records are locked." testId="cash-lock-setting">
      <CashLockApprovalSwitch locked={!cashRules} enabled={approval.enabled} changed={<Changed at={approval.since} by={approval.byName} />} />
      <ChangeCashSwitch
        locked={!cashRules}
        enabled={changeCash.enabled}
        changed={<Changed at={changeCash.since} by={changeCash.byName} testId="change-cash-changed" />}
      />
      <VoucherPhotoSwitch
        locked={!cashRules}
        enabled={voucherPhoto.enabled}
        changed={<Changed at={voucherPhoto.since} by={voucherPhoto.byName} testId="voucher-photo-changed" />}
      />
      {!cashRules && <SettingNote>Changing these needs Edit on both Settings and Cash &amp; Card.</SettingNote>}
    </SettingGroup>
  );

  const qrOrdering = (
    <div className="space-y-8" data-testid="qr-setting">
      <SettingGroup title="QR ordering" description="Guests scan their screen's QR code and order from their seat.">
        <QrOrderingSwitch enabled={qr.enabled} changed={<Changed at={qr.since} by={qr.byName} testId="qr-setting-changed" />} />
      </SettingGroup>
      {qr.enabled && <QrOptionsForm setting={qr} sections={qrSectionList} />}
    </div>
  );

  const account = session.passwordLogin ? (
    <SettingGroup title="Admin password" description="The password you sign in with.">
      <SettingRow title={<span className="font-mono">{session.username}</span>} description={`Password last changed ${formatDateTime(changedAt)}`} />
      <OwnPasswordForm />
    </SettingGroup>
  ) : (
    <SettingGroup title="Your PIN" description="The 4 digits you sign in with." testId="own-pin">
      <SettingRow
        title={session.fullName}
        description={
          <>
            Staff ID <span className="font-mono text-foreground">{session.username}</span> · PIN last changed {formatDateTime(changedAt)}
          </>
        }
        control={<ChangePinButton labelled />}
      />
    </SettingGroup>
  );

  return (
    <PermitProvider access={session.access} area="settings">
      <SettingsTabs initialTab={settingsTab(one(sp.tab))} qr={qr} panels={{ stock, cash, qr: qrOrdering, account }} />
    </PermitProvider>
  );
}
