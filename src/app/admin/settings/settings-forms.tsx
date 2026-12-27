"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { KeyRound, Loader2 } from "lucide-react";
import { setCashLockApproval } from "@/actions/cash";
import { setChangeCash } from "@/actions/change-cash";
import { setVoucherPhoto } from "@/actions/vouchers";
import { setQrOrdering } from "@/actions/qr-setup";
import { type QrOptionsInput, saveQrOptions } from "@/actions/qr-orders";
import { DELIVERIES, DELIVERY_LABEL } from "@/lib/qr/seats";
import type { QrSetting } from "@/lib/qr/settings";
import { changeOwnPassword } from "@/actions/settings";
import { setOperationMode } from "@/actions/openings";
import { OPERATION_MODE_HINT, OPERATION_MODE_LABEL, type OperationMode } from "@/lib/operation-mode";
import { cn } from "cn";
import { Field } from "@/components/field";
import { usePermit } from "@/components/permit";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { useAction } from "@/hooks/use-action";
import { MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH } from "@/lib/auth/password-policy";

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
      className="grid gap-4"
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

/** Staff OK before locking (Admin → Settings). Saved as soon as it is switched. */
export function CashLockApprovalSwitch({ enabled }: { enabled: boolean }) {
  const router = useRouter();
  const action = useAction(setCashLockApproval);
  const { canEdit } = usePermit();
  return (
    <label className="flex cursor-pointer items-start gap-3 rounded-xl border p-3 has-[:disabled]:cursor-default">
      <Switch
        className="mt-1"
        checked={enabled}
        disabled={!canEdit || action.pending}
        aria-label="Staff OK before locking"
        data-testid="cash-lock-approval"
        onCheckedChange={async (on) => {
          if (await action.run({ enabled: on })) router.refresh();
        }}
      />
      <span className="min-w-0 text-sm">
        <span className="flex items-center gap-2 font-medium">
          Staff confirmation before locking
          {action.pending && <Loader2 className="size-3.5 animate-spin text-muted-foreground" />}
        </span>
        <span className="block text-muted-foreground">
          {enabled ? "Records lock when the staff member confirms" : "Records lock immediately"}
        </span>
      </span>
    </label>
  );
}

/** Admin → Settings → Cash & card: is change cash in use? Off by default. */
export function ChangeCashSwitch({ enabled }: { enabled: boolean }) {
  const router = useRouter();
  const action = useAction(setChangeCash);
  const { canEdit } = usePermit();
  return (
    <label className="flex cursor-pointer items-start gap-3 rounded-xl border p-3 has-[:disabled]:cursor-default">
      <Switch
        className="mt-1"
        checked={enabled}
        disabled={!canEdit || action.pending}
        aria-label="Change cash"
        data-testid="change-cash-setting"
        onCheckedChange={async (on) => {
          if (await action.run({ enabled: on })) router.refresh();
        }}
      />
      <span className="min-w-0 text-sm">
        <span className="flex items-center gap-2 font-medium">
          Change cash
          {action.pending && <Loader2 className="size-3.5 animate-spin text-muted-foreground" />}
        </span>
        <span className="block text-muted-foreground">
          {enabled
            ? "Morning and Mid staff can hand change cash to another staff member when they declare"
            : "Off: nobody hands over change cash. Any already handed over can still be finished"}
        </span>
      </span>
    </label>
  );
}

/** Admin → Settings → Cash & card: must each voucher have a live photo? Off by default (staff describe it instead). */
export function VoucherPhotoSwitch({ enabled }: { enabled: boolean }) {
  const router = useRouter();
  const action = useAction(setVoucherPhoto);
  const { canEdit } = usePermit();
  return (
    <label className="flex cursor-pointer items-start gap-3 rounded-xl border p-3 has-[:disabled]:cursor-default">
      <Switch
        className="mt-1"
        checked={enabled}
        disabled={!canEdit || action.pending}
        aria-label="Voucher photo"
        data-testid="voucher-photo-setting"
        onCheckedChange={async (on) => {
          if (await action.run({ enabled: on })) router.refresh();
        }}
      />
      <span className="min-w-0 text-sm">
        <span className="flex items-center gap-2 font-medium">
          Voucher photo
          {action.pending && <Loader2 className="size-3.5 animate-spin text-muted-foreground" />}
        </span>
        <span className="block text-muted-foreground">
          {enabled
            ? "Staff take a photo of each voucher with the app's camera"
            : "Off: staff enter each voucher's amount and what it is for, with no photo"}
        </span>
      </span>
    </label>
  );
}

/** Admin → Settings → Stock operation: Operation 1 (shift-wise) or Operation 2 (day-wise). Saved as soon as it is picked. */
export function OperationModePicker({ mode }: { mode: OperationMode }) {
  const router = useRouter();
  const action = useAction(setOperationMode);
  const { canEdit } = usePermit();
  return (
    <div role="radiogroup" aria-label="Stock operation" className="grid gap-2">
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
            "flex items-start gap-3 rounded-xl border p-3 text-left text-sm transition-colors disabled:cursor-default",
            mode === m ? "border-primary/50 bg-primary/5" : "hover:bg-muted/60",
          )}
        >
          <span className={cn("mt-1 size-3.5 shrink-0 rounded-full border-2", mode === m ? "border-primary bg-primary" : "border-muted-foreground/40")} />
          <span className="min-w-0">
            <span className="flex items-center gap-2 font-medium">
              {OPERATION_MODE_LABEL[m]}
              {action.pending && mode !== m && <Loader2 className="size-3.5 animate-spin text-muted-foreground" />}
            </span>
            <span className="block text-muted-foreground">{OPERATION_MODE_HINT[m]}</span>
            <span className="block text-xs text-muted-foreground">
              {m === "shift"
                ? "Evening Prev. shift difference shows the Morning's."
                : "Morning and Evening each compare with the same shift the day before."}
            </span>
          </span>
        </button>
      ))}
    </div>
  );
}

/** Admin → Settings → QR ordering: shows the QR pages to roles that open them. Off by default. */
export function QrOrderingSwitch({ enabled }: { enabled: boolean }) {
  const router = useRouter();
  const action = useAction(setQrOrdering);
  const { canEdit } = usePermit();
  return (
    <label className="flex cursor-pointer items-start gap-3 rounded-xl border p-3 has-[:disabled]:cursor-default">
      <Switch
        className="mt-1"
        checked={enabled}
        disabled={!canEdit || action.pending}
        aria-label="QR ordering"
        data-testid="qr-ordering-setting"
        onCheckedChange={async (on) => {
          if (await action.run({ enabled: on })) router.refresh();
        }}
      />
      <span className="min-w-0 text-sm">
        <span className="flex items-center gap-2 font-medium">
          QR ordering
          {action.pending && <Loader2 className="size-3.5 animate-spin text-muted-foreground" />}
        </span>
        <span className="block text-muted-foreground">
          {enabled
            ? "The QR pages are open to roles given them in Roles, and staff with the QR switches see the Kitchen display and QR orders"
            : "Off: the QR ordering pages are hidden and screen QR codes take no orders"}
        </span>
      </span>
    </label>
  );
}

/** Admin → Settings → QR ordering, once it is on: whether guests can order, how they get it, and when shows take orders. */
export function QrOptionsForm({ setting }: { setting: QrSetting }) {
  const router = useRouter();
  const action = useAction(saveQrOptions);
  const { canEdit } = usePermit();
  const start: QrOptionsInput = { guestsCanOrder: setting.guestsCanOrder, deliveries: setting.deliveries, counterPayments: setting.counterPayments, windows: setting.windows };
  const [form, setForm] = useState(start);
  const [text, setText] = useState({ opensMin: String(start.windows.opensMin), closesMin: String(start.windows.closesMin), intervalCutoffMin: String(start.windows.intervalCutoffMin) });
  const e = action.fieldErrors;
  const num = (v: string) => (/^\d{1,3}$/.test(v.trim()) ? Number(v) : -1);
  const input: QrOptionsInput = { ...form, windows: { opensMin: num(text.opensMin), closesMin: num(text.closesMin), intervalCutoffMin: num(text.intervalCutoffMin) } };
  const changed = JSON.stringify(input) !== JSON.stringify(start);
  return (
    <form
      className="grid gap-3"
      data-testid="qr-options"
      onSubmit={async (ev) => {
        ev.preventDefault();
        if (await action.run(input)) router.refresh();
      }}
    >
      <label className="flex cursor-pointer items-start gap-3 rounded-xl border p-3 has-[:disabled]:cursor-default">
        <Switch
          className="mt-1"
          checked={form.guestsCanOrder}
          disabled={!canEdit}
          aria-label="Guests can order"
          data-testid="qr-guests-can-order"
          onCheckedChange={(on) => setForm({ ...form, guestsCanOrder: on })}
        />
        <span className="min-w-0 text-sm">
          <span className="block font-medium">Guests can order</span>
          <span className="block text-muted-foreground">
            {form.guestsCanOrder ? "Screen QR codes take orders during each show's ordering window" : "Off: scanning a screen's QR code shows that ordering isn't open"}
          </span>
        </span>
      </label>
      <fieldset className="grid gap-2 rounded-xl border p-3">
        <legend className="px-1 text-sm font-medium">How guests get their order</legend>
        {DELIVERIES.map((d) => (
          <label key={d} className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              className="size-4"
              disabled={!canEdit}
              checked={form.deliveries.includes(d)}
              onChange={(ev) => setForm({ ...form, deliveries: ev.target.checked ? [...form.deliveries, d] : form.deliveries.filter((x) => x !== d) })}
              data-testid={`qr-delivery-${d}`}
            />
            {DELIVERY_LABEL[d]}
          </label>
        ))}
        {e.deliveries && <p className="text-xs text-destructive">{e.deliveries}</p>}
      </fieldset>
      <label className="flex cursor-pointer items-start gap-3 rounded-xl border p-3 has-[:disabled]:cursor-default">
        <Switch
          className="mt-1"
          checked={form.counterPayments}
          disabled={!canEdit}
          aria-label="Pay at the counter"
          data-testid="qr-counter-payments"
          onCheckedChange={(on) => setForm({ ...form, counterPayments: on })}
        />
        <span className="min-w-0 text-sm">
          <span className="block font-medium">Pay at the counter</span>
          <span className="block text-muted-foreground">
            {form.counterPayments ? "Guests can pay at the counter or to the staff member who brings the order" : "Off: guests must pay online"}
            {setting.onlinePayments ? ". Online payment is on (Admin → Payments)." : ". Online payment is off; a super admin sets it up in Payments."}
          </span>
        </span>
      </label>
      {e.counterPayments && <p className="text-xs text-destructive">{e.counterPayments}</p>}
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Opens (min before start)" error={e["windows.opensMin"]}>
          <Input value={text.opensMin} inputMode="numeric" disabled={!canEdit} onChange={(ev) => setText({ ...text, opensMin: ev.target.value })} />
        </Field>
        <Field label="Closes (min before end)" error={e["windows.closesMin"]}>
          <Input value={text.closesMin} inputMode="numeric" disabled={!canEdit} onChange={(ev) => setText({ ...text, closesMin: ev.target.value })} />
        </Field>
        <Field label="Interval orders close (min before)" error={e["windows.intervalCutoffMin"]}>
          <Input value={text.intervalCutoffMin} inputMode="numeric" disabled={!canEdit} onChange={(ev) => setText({ ...text, intervalCutoffMin: ev.target.value })} />
        </Field>
      </div>
      {canEdit && (
        <div>
          <Button type="submit" disabled={!changed || action.pending} data-testid="qr-options-save">
            {action.pending && <Loader2 className="animate-spin" />} Save
          </Button>
        </div>
      )}
    </form>
  );
}
