"use client";

import { useMemo, useState, useTransition } from "react";
import { Check, Copy, KeyRound, Loader2, Pencil, Search, UserPlus, Users } from "lucide-react";
import { toast } from "sonner";
import { cn } from "cn";
import { createStaff, resetStaffPin, setStaffActive, updateStaff } from "@/actions/staff";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { Field } from "@/components/field";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { useAction } from "@/hooks/use-action";
import { STAFF_NAME_MAX } from "@/lib/constants";

type Role = "TL" | "ASSOCIATE";
export type StaffRow = {
  id: string;
  username: string;
  fullName: string;
  role: Role;
  isActive: boolean;
  teams: string[];
  pinChangedAt: string;
};
export type Team = { id: string; name: string };

export function StaffManager({ staff, suggestedId, teams }: { staff: StaffRow[]; suggestedId: string; teams: Team[] }) {
  const [adding, setAdding] = useState(false);
  const [query, setQuery] = useState("");
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? staff.filter((s) => s.fullName.toLowerCase().includes(q) || s.username.includes(q)) : staff;
  }, [staff, query]);
  const tls = staff.filter((s) => s.isActive && s.role === "TL").length;
  const associates = staff.filter((s) => s.isActive && s.role === "ASSOCIATE").length;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-48 flex-1 sm:max-w-xs">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search name or ID" className="h-10 pl-8" aria-label="Search staff" />
        </div>
        <p className="text-sm text-muted-foreground">
          {tls} TL{tls === 1 ? "" : "s"} · {associates} associate{associates === 1 ? "" : "s"}
        </p>
        <Button size="lg" className="ml-auto" onClick={() => setAdding(true)}>
          <UserPlus /> Add staff
        </Button>
      </div>

      {staff.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed p-10 text-center">
          <Users className="size-8 text-muted-foreground" />
          <p className="font-medium">No staff yet</p>
          <p className="text-sm text-muted-foreground">Add your TLs and associates. Each gets a Staff ID and a PIN to sign in.</p>
        </div>
      ) : (
        <ul className="divide-y rounded-2xl border bg-card">
          {shown.map((s) => (
            <StaffItem key={s.id} staff={s} teams={teams} />
          ))}
          {shown.length === 0 && <li className="p-6 text-center text-sm text-muted-foreground">No match.</li>}
        </ul>
      )}

      <Dialog open={adding} onOpenChange={setAdding}>
        <DialogContent>{adding && <AddStaff suggestedId={suggestedId} teams={teams} onClose={() => setAdding(false)} />}</DialogContent>
      </Dialog>
    </div>
  );
}

function RoleBadge({ role }: { role: Role }) {
  return role === "TL" ? <Badge>TL</Badge> : <Badge variant="secondary">Associate</Badge>;
}

function StaffItem({ staff, teams }: { staff: StaffRow; teams: Team[] }) {
  const [editing, setEditing] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [toggling, setToggling] = useState(false);
  const [pin, setPin] = useState<string | null>(null);
  const toggle = useAction(setStaffActive);
  const [resetPending, startReset] = useTransition();

  return (
    <li className={cn("flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-3 sm:px-4", !staff.isActive && "opacity-60")}>
      <div className="flex size-10 shrink-0 items-center justify-center rounded-full bg-muted font-mono text-sm font-semibold">
        {staff.username}
      </div>
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-2 font-medium">
          {staff.fullName} <RoleBadge role={staff.role} />
          {staff.teams.map((id) => (
            <Badge key={id} variant="outline">
              {teams.find((t) => t.id === id)?.name ?? "Team"}
            </Badge>
          ))}
          {staff.teams.length === 0 && staff.isActive && <span className="text-xs text-warning">No team</span>}
        </p>
        <p className="text-xs text-muted-foreground">
          Staff ID <span className="font-mono">{staff.username}</span> · PIN set {staff.pinChangedAt}
        </p>
      </div>
      <div className="flex items-center gap-1.5">
        <label className="mr-2 flex items-center gap-2 text-xs text-muted-foreground">
          <Switch checked={staff.isActive} onCheckedChange={() => setToggling(true)} aria-label={`Enable ${staff.fullName}`} />
          <span className="hidden sm:inline">{staff.isActive ? "Enabled" : "Disabled"}</span>
        </label>
        <Button variant="outline" size="sm" onClick={() => setEditing(true)} aria-label={`Edit ${staff.fullName}`}>
          <Pencil /> <span className="hidden sm:inline">Edit</span>
        </Button>
        <Button variant="outline" size="sm" onClick={() => setResetting(true)} aria-label={`Reset PIN for ${staff.fullName}`}>
          <KeyRound /> <span className="hidden sm:inline">Reset PIN</span>
        </Button>
      </div>

      <Dialog open={editing} onOpenChange={setEditing}>
        <DialogContent>{editing && <EditStaff staff={staff} teams={teams} onClose={() => setEditing(false)} />}</DialogContent>
      </Dialog>

      <ConfirmDialog
        open={resetting}
        onOpenChange={setResetting}
        title={`New PIN for ${staff.fullName}?`}
        description="A new random PIN is created and shown once. Their devices are signed out."
        confirmLabel="Create new PIN"
        pending={resetPending}
        onConfirm={() =>
          startReset(async () => {
            const result = await resetStaffPin({ userId: staff.id }).catch(() => null);
            if (!result) return void toast.error("Could not reach the server. Try again.");
            if (!result.ok) return void toast.error(result.error);
            setResetting(false);
            setPin(result.data!.pin);
          })
        }
      />

      <Dialog open={pin !== null} onOpenChange={(open) => !open && setPin(null)}>
        <DialogContent>
          {pin && (
            <Credentials
              title="New PIN created"
              name={staff.fullName}
              username={staff.username}
              pin={pin}
              onDone={() => setPin(null)}
            />
          )}
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={toggling}
        onOpenChange={setToggling}
        title={staff.isActive ? `Disable ${staff.fullName}?` : `Enable ${staff.fullName}?`}
        description={
          staff.isActive
            ? "They are signed out and cannot sign in until enabled again. Past counts keep their name."
            : "They can sign in again with their Staff ID and PIN."
        }
        confirmLabel={staff.isActive ? "Disable" : "Enable"}
        destructive={staff.isActive}
        pending={toggle.pending}
        onConfirm={async () => {
          if (await toggle.run({ userId: staff.id, isActive: !staff.isActive })) setToggling(false);
        }}
      />
    </li>
  );
}

function RolePicker({ value, onChange }: { value: Role; onChange: (role: Role) => void }) {
  const options: { role: Role; label: string; hint: string }[] = [
    { role: "ASSOCIATE", label: "Associate", hint: "Counts stock" },
    { role: "TL", label: "TL", hint: "Counts stock and does the allocation" },
  ];
  return (
    <div role="radiogroup" aria-label="Role" className="grid grid-cols-2 gap-2">
      {options.map((o) => (
        <button
          key={o.role}
          type="button"
          role="radio"
          aria-checked={value === o.role}
          onClick={() => onChange(o.role)}
          className={cn(
            "rounded-xl border p-3 text-left transition-colors",
            value === o.role ? "border-primary bg-primary/10 ring-2 ring-primary/30" : "hover:bg-muted",
          )}
        >
          <p className="font-medium">{o.label}</p>
          <p className="text-xs text-muted-foreground">{o.hint}</p>
        </button>
      ))}
    </div>
  );
}

/** Lobby / Gold. Associates pick one; a TL may lead both (a common TL). */
function TeamPicker({ teams, role, value, onChange, error }: { teams: Team[]; role: Role; value: string[]; onChange: (v: string[]) => void; error?: string }) {
  if (teams.length === 0) return null;
  return (
    <div className="grid gap-1.5">
      <p className="text-sm font-medium">Team</p>
      <div role="group" aria-label="Team" className="grid grid-cols-2 gap-2">
        {teams.map((t) => {
          const on = value.includes(t.id);
          return (
            <button
              key={t.id}
              type="button"
              role="checkbox"
              aria-checked={on}
              onClick={() => onChange(role === "TL" ? (on ? value.filter((v) => v !== t.id) : [...value, t.id]) : on ? [] : [t.id])}
              className={cn("flex h-11 items-center gap-2 rounded-xl border px-3 text-left", on ? "border-primary bg-primary/10 ring-2 ring-primary/30" : "hover:bg-muted")}
            >
              <span className={cn("flex size-5 items-center justify-center rounded border", on && "border-primary bg-primary text-primary-foreground")}>
                {on && <Check className="size-3.5" />}
              </span>
              {t.name}
            </button>
          );
        })}
      </div>
      <p className={cn("text-xs", error ? "text-destructive" : "text-muted-foreground")}>
        {error ?? (role === "TL" ? "Tick both to make a common TL for both teams." : "An associate belongs to one team.")}
      </p>
    </div>
  );
}

function AddStaff({ suggestedId, teams, onClose }: { suggestedId: string; teams: Team[]; onClose: () => void }) {
  const [form, setForm] = useState<{ fullName: string; username: string; role: Role; teams: string[] }>({
    fullName: "",
    username: suggestedId,
    role: "ASSOCIATE",
    teams: [],
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [pending, start] = useTransition();
  const [created, setCreated] = useState<{ fullName: string; username: string; pin: string } | null>(null);

  if (created) {
    return (
      <Credentials
        title="Staff added"
        name={created.fullName}
        username={created.username}
        pin={created.pin}
        onDone={onClose}
        doneLabel="Done"
      />
    );
  }

  return (
    <form
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const result = await createStaff(form).catch(() => null);
          if (!result) return void toast.error("Could not reach the server. Try again.");
          if (!result.ok) {
            setErrors(result.fieldErrors ?? {});
            return void toast.error(result.error);
          }
          setCreated({ fullName: form.fullName.trim(), username: form.username, pin: result.data!.pin });
        });
      }}
    >
      <DialogHeader>
        <DialogTitle>Add staff</DialogTitle>
        <DialogDescription>A PIN is created for them and shown on the next screen.</DialogDescription>
      </DialogHeader>
      <Field label="Full name" error={errors.fullName}>
        <Input
          className="h-11"
          value={form.fullName}
          maxLength={STAFF_NAME_MAX}
          onChange={(e) => setForm({ ...form, fullName: e.target.value })}
          autoComplete="off"
          autoFocus
          required
        />
      </Field>
      <Field label="Staff ID" error={errors.username} hint="4 digits. They type this to sign in.">
        <Input
          className="h-11 font-mono text-lg tracking-widest"
          inputMode="numeric"
          pattern="\d{4}"
          maxLength={4}
          value={form.username}
          onChange={(e) => setForm({ ...form, username: e.target.value.replace(/\D/g, "").slice(0, 4) })}
          autoComplete="off"
          required
        />
      </Field>
      <div className="grid gap-1.5">
        <p className="text-sm font-medium">Role</p>
        <RolePicker value={form.role} onChange={(role) => setForm({ ...form, role, teams: role === "TL" ? form.teams : form.teams.slice(0, 1) })} />
      </div>
      <TeamPicker teams={teams} role={form.role} value={form.teams} onChange={(t) => setForm({ ...form, teams: t })} error={errors.teams} />
      <DialogFooter>
        <Button type="button" variant="outline" size="lg" onClick={onClose} disabled={pending}>
          Cancel
        </Button>
        <Button type="submit" size="lg" disabled={pending}>
          {pending ? <Loader2 className="animate-spin" /> : <UserPlus />} Add staff
        </Button>
      </DialogFooter>
    </form>
  );
}

function EditStaff({ staff, teams, onClose }: { staff: StaffRow; teams: Team[]; onClose: () => void }) {
  const [form, setForm] = useState({ fullName: staff.fullName, role: staff.role, teams: staff.teams });
  const action = useAction(updateStaff);
  return (
    <form
      className="grid gap-4"
      onSubmit={async (e) => {
        e.preventDefault();
        if (await action.run({ userId: staff.id, ...form })) onClose();
      }}
    >
      <DialogHeader>
        <DialogTitle>Edit {staff.fullName}</DialogTitle>
        <DialogDescription>
          Staff ID <span className="font-mono">{staff.username}</span>. Changing the role signs them out once.
        </DialogDescription>
      </DialogHeader>
      <Field label="Full name" error={action.fieldErrors.fullName}>
        <Input
          className="h-11"
          value={form.fullName}
          maxLength={STAFF_NAME_MAX}
          onChange={(e) => setForm({ ...form, fullName: e.target.value })}
          required
          autoFocus
        />
      </Field>
      <div className="grid gap-1.5">
        <p className="text-sm font-medium">Role</p>
        <RolePicker value={form.role} onChange={(role) => setForm({ ...form, role, teams: role === "TL" ? form.teams : form.teams.slice(0, 1) })} />
      </div>
      <TeamPicker teams={teams} role={form.role} value={form.teams} onChange={(t) => setForm({ ...form, teams: t })} error={action.fieldErrors.teams} />
      <DialogFooter>
        <Button type="button" variant="outline" size="lg" onClick={onClose} disabled={action.pending}>
          Cancel
        </Button>
        <Button type="submit" size="lg" disabled={action.pending}>
          {action.pending && <Loader2 className="animate-spin" />} Save
        </Button>
      </DialogFooter>
    </form>
  );
}

/** Shows sign-in details once, with a copy button. */
function Credentials({
  title,
  name,
  username,
  pin,
  onDone,
  doneLabel = "Done",
}: {
  title: string;
  name: string;
  username: string;
  pin: string;
  onDone: () => void;
  doneLabel?: string;
}) {
  const [copied, setCopied] = useState(false);
  const text = `${name}\nStaff ID: ${username}\nPIN: ${pin}`;
  return (
    <div className="grid gap-4">
      <DialogHeader>
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>Give these to {name}. The PIN is not shown again — they can change it after signing in.</DialogDescription>
      </DialogHeader>
      <div className="grid grid-cols-2 gap-3">
        <div className="rounded-xl border bg-muted/40 p-3 text-center">
          <p className="text-xs text-muted-foreground">Staff ID</p>
          <p className="font-mono text-3xl font-semibold tracking-widest">{username}</p>
        </div>
        <div className="rounded-xl border border-primary/40 bg-primary/10 p-3 text-center">
          <p className="text-xs text-muted-foreground">PIN</p>
          <p className="font-mono text-3xl font-semibold tracking-widest" data-testid="new-pin">
            {pin}
          </p>
        </div>
      </div>
      <DialogFooter>
        <Button
          type="button"
          variant="outline"
          size="lg"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(text);
              setCopied(true);
            } catch {
              toast.error("Copy failed — please note the PIN down.");
            }
          }}
        >
          {copied ? <Check /> : <Copy />} {copied ? "Copied" : "Copy"}
        </Button>
        <Button type="button" size="lg" onClick={onDone}>
          {doneLabel}
        </Button>
      </DialogFooter>
    </div>
  );
}
