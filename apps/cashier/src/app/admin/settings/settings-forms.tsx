"use client";

import { useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { KeyRound, Loader2 } from "lucide-react";
import { setCashLockApproval } from "@/actions/cash";
import { setClosingColumn } from "@/actions/closing-columns";
import { setChangeCash } from "@/actions/change-cash";
import { setVoucherPhoto } from "@/actions/vouchers";
import { setQrOrdering } from "@/actions/qr-setup";
import { changeOwnPassword } from "@/actions/settings";
import { setOperationMode } from "@/actions/openings";
import { OPTIONAL_COLUMN_INFO, OPTIONAL_COLUMNS, type OptionalColumn } from "@/lib/closing-columns";
import { OPERATION_MODE_HINT, OPERATION_MODE_LABEL, type OperationMode } from "@/lib/operation-mode";
import { cn } from "cn";
import { Field } from "@kg/ui/field";
import { usePermit } from "@/components/permit";
import { Button } from "@kg/ui/button";
import { Input } from "@kg/ui/input";
import { Switch } from "@kg/ui/switch";
import { useAction } from "@/hooks/use-action";
import { MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH } from "@/lib/auth/password-policy";
import type { ActionResult } from "@kg/core/action";
import { SettingRow } from "./setting-layout";

const PASSWORD_HINT = `At least ${MIN_PASSWORD_LENGTH} characters, with letters and numbers.`;

function PasswordInput(props: React.ComponentProps<typeof Input>) {
  return <Input type="password" maxLength={MAX_PASSWORD_LENGTH} className="h-10" {...props} />;
}

export function OwnPasswordForm() {
  const [form, setForm] = useState({ current: "", password: "", confirm: "" });
  const action = useAction(changeOwnPassword);
  const e = action.fieldErrors;
  return (
    <form
      className="grid gap-4 p-4 sm:max-w-md sm:px-5"
      onSubmit={async (ev) => {
        ev.preventDefault();
        if (await action.run(form)) setForm({ current: "", password: "", confirm: "" });
      }}
    >
      <Field label="Current password" error={e.current}>
        <PasswordInput autoComplete="current-password" value={form.current} onChange={(ev) => setForm({ ...form, current: ev.target.value })} required />
      </Field>
      <Field label="New password" error={e.password} hint={PASSWORD_HINT}>
        <PasswordInput autoComplete="new-password" value={form.password} onChange={(ev) => setForm({ ...form, password: ev.target.value })} required />
      </Field>
      <Field label="Confirm new password" error={e.confirm}>
        <PasswordInput autoComplete="new-password" value={form.confirm} onChange={(ev) => setForm({ ...form, confirm: ev.target.value })} required />
      </Field>
      <div>
        <Button type="submit" size="lg" disabled={action.pending}>
          {action.pending ? <Loader2 className="animate-spin" /> : <KeyRound />} Change password
        </Button>
      </div>
    </form>
  );
}

type SwitchProps = { enabled: boolean; changed?: ReactNode; /** Shown, but this person may not change it. */ locked?: boolean };

/** A row with a switch that is saved as soon as it is pressed. */
function SwitchRow({
  save,
  enabled,
  title,
  label = title,
  description,
  changed,
  locked,
  testId,
}: SwitchProps & { save: (input: { enabled: boolean }) => Promise<ActionResult>; title: string; label?: string; description: string; testId: string }) {
  const router = useRouter();
  const action = useAction(save);
  const { canEdit } = usePermit();
  return (
    <SettingRow
      label
      title={
        <>
          {title}
          {action.pending && <Loader2 className="size-3.5 animate-spin text-muted-foreground" />}
        </>
      }
      description={description}
      meta={changed}
      control={
        <Switch
          checked={enabled}
          disabled={locked || !canEdit || action.pending}
          aria-label={label}
          data-testid={testId}
          onCheckedChange={async (on) => {
            if (await action.run({ enabled: on })) router.refresh();
          }}
        />
      }
    />
  );
}

/** Staff OK before locking (Admin → Settings → Cash & card). */
export function CashLockApprovalSwitch(props: SwitchProps) {
  return (
    <SwitchRow
      {...props}
      save={setCashLockApproval}
      title="Staff confirmation before locking"
      label="Staff OK before locking"
      description={props.enabled ? "Records lock when the staff member confirms" : "Records lock immediately"}
      testId="cash-lock-approval"
    />
  );
}

/** Admin → Settings → Cash & card: is change cash in use? Off by default. */
export function ChangeCashSwitch(props: SwitchProps) {
  return (
    <SwitchRow
      {...props}
      save={setChangeCash}
      title="Change cash"
      description={
        props.enabled
          ? "Morning and Mid staff can hand change cash to another staff member when they declare"
          : "Nobody hands over change cash. Any already handed over can still be finished"
      }
      testId="change-cash-setting"
    />
  );
}

/** Admin → Settings → Cash & card: must each voucher have a live photo? Off by default (staff describe it instead). */
export function VoucherPhotoSwitch(props: SwitchProps) {
  return (
    <SwitchRow
      {...props}
      save={setVoucherPhoto}
      title="Voucher photo"
      description={
        props.enabled ? "Staff take a photo of each voucher with the app's camera" : "Staff enter each voucher's amount and what it is for, with no photo"
      }
      testId="voucher-photo-setting"
    />
  );
}

/** Admin → Settings → QR ordering: shows the QR pages to roles that open them. Off by default. */
export function QrOrderingSwitch(props: SwitchProps) {
  return (
    <SwitchRow
      {...props}
      save={setQrOrdering}
      title="QR ordering"
      description={
        props.enabled ? "The QR pages are open to the roles that have them (Admin → Roles)" : "The QR pages are hidden and screen QR codes take no orders"
      }
      testId="qr-ordering-setting"
    />
  );
}

/** Admin → Settings → Stock operation: Operation 1 (shift-wise) or Operation 2 (day-wise). Saved as soon as it is picked. */
export function OperationModePicker({ mode }: { mode: OperationMode }) {
  const router = useRouter();
  const action = useAction(setOperationMode);
  const { canEdit } = usePermit();
  return (
    <div role="radiogroup" aria-label="Stock operation" className="grid gap-3 p-4 sm:grid-cols-2 sm:p-5">
      {(["shift", "day"] as const).map((m) => (
        <button
          key={m}
          type="button"
          role="radio"
          aria-checked={mode === m}
          disabled={!canEdit || action.pending}
          data-testid={`operation-mode-${m}`}
          onClick={async () => {
            if (m !== mode && (await action.run({ mode: m }))) router.refresh();
          }}
          className={cn(
            "flex items-start gap-3 rounded-xl border p-4 text-left text-sm transition-colors disabled:cursor-default",
            mode === m ? "border-primary bg-primary/5" : "hover:bg-muted/60",
          )}
        >
          <span className={cn("mt-0.5 size-4 shrink-0 rounded-full border-2", mode === m ? "border-[5px] border-primary" : "border-muted-foreground/40")} />
          <span className="min-w-0">
            <span className="flex items-center gap-2 font-medium">
              {OPERATION_MODE_LABEL[m]}
              {action.pending && mode !== m && <Loader2 className="size-3.5 animate-spin text-muted-foreground" />}
            </span>
            <span className="mt-0.5 block text-muted-foreground">{OPERATION_MODE_HINT[m]}</span>
            <span className="mt-2 block text-xs text-muted-foreground">
              {m === "shift" ? "Evening Prev. shift difference shows the Morning's." : "Morning and Evening each compare with the same shift the day before."}
            </span>
          </span>
        </button>
      ))}
    </div>
  );
}

/**
 * Admin → Settings → Stock: the Stock Closing table's optional columns, each shown or hidden
 * for everyone (off by default: none of them had ever been filled). A sheet with a figure in a
 * hidden column still shows it.
 */
export function ClosingColumnSwitches({ shown }: { shown: OptionalColumn[] }) {
  return (
    <>
      {OPTIONAL_COLUMNS.map((column) => (
        <SwitchRow
          key={column}
          enabled={shown.includes(column)}
          save={(input) => setClosingColumn({ column, shown: input.enabled })}
          title={OPTIONAL_COLUMN_INFO[column].label}
          label={`Show ${OPTIONAL_COLUMN_INFO[column].label} on the closing sheets`}
          description={OPTIONAL_COLUMN_INFO[column].description}
          testId={`closing-column-${column}`}
        />
      ))}
    </>
  );
}
