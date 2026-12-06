"use client";

import { useState } from "react";
import { KeyRound, Loader2 } from "lucide-react";
import { changeOwnPassword } from "@/actions/settings";
import { Field } from "@/components/field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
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
