"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { KeyRound, Loader2 } from "lucide-react";
import { setCashLockApproval } from "@/actions/cash";
import { changeOwnPassword } from "@/actions/settings";
import { Field } from "@/components/field";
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
  return (
    <label className="flex cursor-pointer items-start gap-3 rounded-xl border p-3 has-[:disabled]:cursor-default">
      <Switch
        className="mt-1"
        checked={enabled}
        disabled={action.pending}
        aria-label="Staff OK before locking"
        data-testid="cash-lock-approval"
        onCheckedChange={async (on) => {
          if (await action.run({ enabled: on })) router.refresh();
        }}
      />
      <span className="min-w-0 text-sm">
        <span className="flex items-center gap-2 font-medium">
          Staff OK before locking: {enabled ? "on" : "off"}
          {action.pending && <Loader2 className="size-3.5 animate-spin text-muted-foreground" />}
        </span>
        <span className="block text-muted-foreground">
          {enabled
            ? "Lock sends the final figures to the staff member. It locks only when they press OK."
            : "Lock locks straight away, as long as no correction is waiting for the staff member. They are told on their phone."}
        </span>
      </span>
    </label>
  );
}
