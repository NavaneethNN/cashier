"use client";

import { useState } from "react";
import { KeyRound, Loader2 } from "lucide-react";
import { changeOwnPassword, resetAccountPassword, setAccountActive } from "@/actions/settings";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { Field } from "@/components/field";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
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

type StaffAccount = { id: string; username: string; isActive: boolean; sectionName: string; passwordChangedAt: string };

export function StaffAccountRow({ account }: { account: StaffAccount }) {
  const [resetting, setResetting] = useState(false);
  const [toggling, setToggling] = useState(false);
  const toggle = useAction(setAccountActive);
  return (
    <li className="flex flex-wrap items-center gap-3 px-3 py-3">
      <div className="min-w-0 flex-1">
        <p className="font-medium">
          {account.sectionName} <span className="font-mono text-sm text-muted-foreground">({account.username})</span>
        </p>
        <p className="text-xs text-muted-foreground">Password changed {account.passwordChangedAt}</p>
      </div>
      <label className="flex items-center gap-2 text-xs text-muted-foreground">
        <Switch checked={account.isActive} onCheckedChange={() => setToggling(true)} aria-label={`Enable ${account.username}`} />
        {account.isActive ? "Enabled" : "Disabled"}
      </label>
      <Button variant="outline" size="sm" onClick={() => setResetting(true)}>
        <KeyRound /> Set password
      </Button>

      <Dialog open={resetting} onOpenChange={setResetting}>
        <DialogContent>{resetting && <ResetForm account={account} onClose={() => setResetting(false)} />}</DialogContent>
      </Dialog>

      <ConfirmDialog
        open={toggling}
        onOpenChange={setToggling}
        title={account.isActive ? `Disable “${account.username}”?` : `Enable “${account.username}”?`}
        description={
          account.isActive
            ? `${account.sectionName} staff will be signed out and unable to sign in until re-enabled.`
            : `${account.sectionName} staff will be able to sign in again.`
        }
        confirmLabel={account.isActive ? "Disable" : "Enable"}
        destructive={account.isActive}
        pending={toggle.pending}
        onConfirm={async () => {
          if (await toggle.run({ userId: account.id, isActive: !account.isActive })) setToggling(false);
        }}
      />
    </li>
  );
}

function ResetForm({ account, onClose }: { account: StaffAccount; onClose: () => void }) {
  const [form, setForm] = useState({ password: "", confirm: "" });
  const action = useAction(resetAccountPassword);
  return (
    <form
      className="grid gap-4"
      onSubmit={async (ev) => {
        ev.preventDefault();
        if (await action.run({ userId: account.id, ...form })) onClose();
      }}
    >
      <DialogHeader>
        <DialogTitle>New password for “{account.username}”</DialogTitle>
        <DialogDescription>Share it with {account.sectionName} staff. Every device signed in to this account will be signed out.</DialogDescription>
      </DialogHeader>
      <Field label="New password" error={action.fieldErrors.password} hint={PASSWORD_HINT}>
        <PasswordInput autoComplete="new-password" value={form.password} onChange={(ev) => setForm({ ...form, password: ev.target.value })} required autoFocus />
      </Field>
      <Field label="Confirm password" error={action.fieldErrors.confirm}>
        <PasswordInput autoComplete="new-password" value={form.confirm} onChange={(ev) => setForm({ ...form, confirm: ev.target.value })} required />
      </Field>
      <DialogFooter>
        <Button type="button" variant="outline" size="lg" onClick={onClose} disabled={action.pending}>
          Cancel
        </Button>
        <Button type="submit" size="lg" disabled={action.pending}>
          {action.pending && <Loader2 className="animate-spin" />} Save password
        </Button>
      </DialogFooter>
    </form>
  );
}
