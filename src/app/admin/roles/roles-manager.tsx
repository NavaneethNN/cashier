"use client";

import { useEffect, useState } from "react";
import { Copy, Eye, Loader2, Lock, Pencil, Plus, ShieldCheck, Trash2 } from "lucide-react";
import { cn } from "cn";
import { deleteRole, saveRole } from "@/actions/roles";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { Field } from "@/components/field";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { useAction } from "@/hooks/use-action";
import { ROLE_NAME_MAX } from "@/lib/constants";
import type { RoleView } from "@/lib/data/roles";
import { clearDraft, loadDraft, saveDraft, useHasDraft } from "@/lib/drafts";
import { type Access, type Area, AREAS, can, cleanAccess, type Level, openAreas } from "@/lib/permissions";

type Form = { name: string } & Omit<Access, "isSuper">;

const EMPTY: Form = { name: "", permissions: {}, onRoster: false, countsStock: false, declaresCash: false, teamLeader: false, locksStock: false };
const formOf = (role: RoleView): Form => {
  const { permissions, onRoster, countsStock, declaresCash, teamLeader, locksStock } = role.access;
  return { name: role.name, permissions, onRoster, countsStock, declaresCash, teamLeader, locksStock };
};

const NEW_DRAFT = "role-new";
const editDraft = (role: RoleView) => `role:${role.id}`;
const copyDraft = (role: RoleView) => `role-copy:${role.id}`;

/** What is open: an existing role, or a new one (blank, or a copy of another). */
type Editing = { role: RoleView | null; start: Form; /** Where it is kept on the device until saved. */ draftKey: string };

export function RolesManager({ roles }: { roles: RoleView[] }) {
  const [editing, setEditing] = useState<Editing | null>(null);
  const hasDraft = useHasDraft(NEW_DRAFT);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">
          {roles.length} {roles.length === 1 ? "role" : "roles"}. A change applies to everyone with the role right away.
        </p>
        <Button size="lg" onClick={() => setEditing({ role: null, start: EMPTY, draftKey: NEW_DRAFT })} data-testid="role-add">
          <Plus /> {hasDraft ? "Continue new role (not saved)" : "New role"}
        </Button>
      </div>

      <ul className="grid gap-3 lg:grid-cols-2" data-testid="role-list">
        {roles.map((r) => (
          <RoleCard
            key={r.id}
            role={r}
            onEdit={() => setEditing({ role: r, start: formOf(r), draftKey: editDraft(r) })}
            onCopy={() => setEditing({ role: null, start: { ...formOf(r), name: "" }, draftKey: copyDraft(r) })}
          />
        ))}
      </ul>

      <Dialog open={editing !== null} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-2xl">
          {editing && <RoleForm key={editing.draftKey} {...editing} onClose={() => setEditing(null)} />}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function RoleCard({ role, onEdit, onCopy }: { role: RoleView; onEdit: () => void; onCopy: () => void }) {
  const [confirm, setConfirm] = useState(false);
  const remove = useAction(deleteRole);
  const hasDraft = useHasDraft(editDraft(role), role.version);
  const a = role.access;
  const areas = openAreas(a);
  const edit = areas.filter((x) => can(a, x.key, "EDIT") && x.edit);
  const read = areas.filter((x) => !edit.includes(x));
  const work = [
    a.onRoster && "On the Duty Roster",
    a.teamLeader && "Team leader",
    a.countsStock && "Counts stock",
    a.declaresCash && "Declares own cash",
    !a.isSuper && a.locksStock && "Locks stock closing",
  ].filter((x) => x !== false);
  return (
    <li className="flex flex-col rounded-2xl border bg-card p-4" data-testid={`role-${role.name}`}>
      <div className="flex items-start justify-between gap-3">
        <h2 className="flex min-w-0 items-center gap-2 font-semibold break-words">
          {a.isSuper && <ShieldCheck className="size-4 shrink-0 text-primary" aria-hidden />}
          {role.name}
        </h2>
        <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
          {role.people} {role.people === 1 ? "person" : "people"}
        </span>
      </div>

      {a.isSuper ? (
        <p className="mt-2 text-sm text-muted-foreground">Full access to everything, and the only role that manages roles. It cannot be changed or deleted.</p>
      ) : (
        <dl className="mt-3 grid gap-2 text-sm">
          <Line icon={<Pencil className="size-3.5" />} label="Edit" items={edit.map((x) => x.label)} />
          <Line icon={<Eye className="size-3.5" />} label="Read only" items={read.map((x) => x.label)} />
          <Line icon={<ShieldCheck className="size-3.5" />} label="Work" items={work} />
        </dl>
      )}

      {!a.isSuper && (
        <div className="mt-auto flex flex-wrap items-center gap-1 pt-3">
          <Button variant="outline" size="sm" onClick={onEdit} aria-label={`Edit ${role.name}`}>
            <Pencil /> {hasDraft ? "Continue editing (not saved)" : "Edit"}
          </Button>
          <Button variant="ghost" size="sm" onClick={onCopy} aria-label={`Copy ${role.name}`}>
            <Copy /> Copy
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="ml-auto text-destructive"
            onClick={() => setConfirm(true)}
            disabled={role.people > 0}
            title={role.people > 0 ? "Give its people another role first" : undefined}
            aria-label={`Delete ${role.name}`}
          >
            <Trash2 /> Delete
          </Button>
        </div>
      )}

      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title={`Delete the role ${role.name}?`}
        description="Nobody has this role. Deleting it cannot be undone."
        confirmLabel="Delete role"
        destructive
        pending={remove.pending}
        onConfirm={async () => {
          if (await remove.run({ id: role.id })) setConfirm(false);
        }}
      />
    </li>
  );
}

function Line({ icon, label, items }: { icon: React.ReactNode; label: string; items: string[] }) {
  return (
    <div className="grid grid-cols-[6rem_1fr] gap-2">
      <dt className="flex items-center gap-1.5 self-start pt-0.5 text-xs text-muted-foreground">
        {icon} {label}
      </dt>
      <dd className="flex flex-wrap gap-1">
        {items.length === 0 ? (
          <span className="text-muted-foreground">None</span>
        ) : (
          items.map((i) => (
            <Badge key={i} variant="secondary">
              {i}
            </Badge>
          ))
        )}
      </dd>
    </div>
  );
}

const LEVELS: { value: Level | null; label: string }[] = [
  { value: null, label: "No access" },
  { value: "READ", label: "Read only" },
  { value: "EDIT", label: "Edit" },
];

/** A new role or an edit. What is typed stays on this device until it is saved or cancelled. */
function RoleForm({ role, start, draftKey, onClose }: Editing & { onClose: () => void }) {
  const base = role?.version ?? null;
  const [form, setForm] = useState<Form>(() => {
    const draft = loadDraft<Partial<Form>>(draftKey, base);
    return draft ? { ...EMPTY, ...draft, permissions: { ...draft.permissions } } : start;
  });
  const [initial] = useState(() => JSON.stringify(start));
  const action = useAction(saveRole);

  useEffect(() => {
    if (JSON.stringify(form) === initial) clearDraft(draftKey);
    else saveDraft(draftKey, form, base);
  }, [form, initial, draftKey, base]);

  const setLevel = (area: Area, level: Level | null) =>
    setForm((f) => {
      const permissions = { ...f.permissions };
      if (level) permissions[area] = level;
      else delete permissions[area];
      return { ...f, permissions, locksStock: permissions.closing === "EDIT" && f.locksStock };
    });

  // What will be stored: switches that need another one are off without it.
  const access = cleanAccess({ ...form, isSuper: false });
  const nothing = openAreas(access).length === 0 && !access.onRoster && !access.declaresCash;

  return (
    <form
      className="grid gap-5"
      onSubmit={async (e) => {
        e.preventDefault();
        const { permissions, onRoster, countsStock, declaresCash, teamLeader, locksStock } = access;
        const input = { name: form.name, permissions: permissions as Record<string, Level>, onRoster, countsStock, declaresCash, teamLeader, locksStock };
        if (await action.run(role ? { ...input, id: role.id, base: role.version } : input)) {
          clearDraft(draftKey);
          onClose();
        }
      }}
    >
      <DialogHeader>
        <DialogTitle>{role ? `Edit ${role.name}` : "New role"}</DialogTitle>
        <DialogDescription>
          {role && role.people > 0
            ? `Applies to ${role.people} ${role.people === 1 ? "person" : "people"} as soon as you save.`
            : "Read only lets people look and download. Edit lets them change things too."}
        </DialogDescription>
      </DialogHeader>

      <Field label="Role name" error={action.fieldErrors.name}>
        <Input className="h-10" value={form.name} maxLength={ROLE_NAME_MAX} onChange={(e) => setForm({ ...form, name: e.target.value })} autoComplete="off" required data-testid="role-name" />
      </Field>

      <fieldset className="grid gap-2">
        <legend className="mb-2 text-sm font-medium">Pages</legend>
        <div className="divide-y rounded-xl border">
          {AREAS.map((a) => {
            const current = form.permissions[a.key] ?? null;
            return (
              <div key={a.key} className="grid gap-2 p-3 sm:grid-cols-[minmax(0,1fr)_17rem] sm:items-center" data-testid={`role-area-${a.key}`}>
                <div className="min-w-0">
                  <p className="text-sm font-medium">{a.label}</p>
                  <p className="text-xs text-muted-foreground">{a.hint}</p>
                </div>
                <div role="radiogroup" aria-label={a.label} className="grid grid-cols-3 gap-0.5 rounded-lg border bg-muted/60 p-0.5">
                  {LEVELS.filter((l) => l.value !== "EDIT" || a.edit).map((l) => (
                    <button
                      key={l.label}
                      type="button"
                      role="radio"
                      aria-checked={current === l.value}
                      onClick={() => setLevel(a.key, l.value)}
                      className={cn(
                        "h-8 rounded-md border px-1.5 text-xs font-medium whitespace-nowrap transition-colors",
                        current !== l.value
                          ? "border-transparent text-muted-foreground hover:bg-card/70 hover:text-foreground"
                          : l.value === "EDIT"
                            ? "border-primary/30 bg-primary/10 font-semibold text-primary shadow-sm"
                            : "bg-card font-semibold shadow-sm",
                      )}
                    >
                      {l.label}
                    </button>
                  ))}
                </div>
                {a.key === "closing" && current === "EDIT" && (
                  <Toggle
                    className="sm:col-span-2"
                    label="Can lock and unlock"
                    hint="Lock and unlock closing sheets, close and reopen staff counts"
                    checked={form.locksStock}
                    onChange={(locksStock) => setForm({ ...form, locksStock })}
                    testId="role-locks-stock"
                    icon={<Lock className="size-3.5" />}
                  />
                )}
                {a.key === "staff" && current === "EDIT" && (
                  <p className="text-xs text-muted-foreground sm:col-span-2">
                    They manage everyone except themselves, people whose role can also edit staff, and people whose role opens something theirs does not. Only a super admin gives this role.
                  </p>
                )}
              </div>
            );
          })}
        </div>
      </fieldset>

      <fieldset className="grid gap-2">
        <legend className="mb-2 text-sm font-medium">Work</legend>
        <div className="grid gap-4 rounded-xl border p-3">
          <Toggle
            label="On the Duty Roster"
            hint="Gets a section and a shift, and opens on My duties"
            checked={form.onRoster}
            onChange={(onRoster) => setForm({ ...form, onRoster, countsStock: onRoster && form.countsStock, teamLeader: onRoster && form.teamLeader })}
            testId="role-on-roster"
          />
          <Toggle
            label="Counts stock"
            hint={form.onRoster ? "In the section they are rostered in, if that section counts stock" : "Needs On the Duty Roster"}
            checked={access.countsStock}
            disabled={!form.onRoster}
            onChange={(countsStock) => setForm({ ...form, countsStock })}
            testId="role-counts-stock"
          />
          <Toggle
            label="Team leader"
            hint={form.onRoster ? "Shown as TL on the roster" : "Needs On the Duty Roster"}
            checked={access.teamLeader}
            disabled={!form.onRoster}
            onChange={(teamLeader) => setForm({ ...form, teamLeader })}
            testId="role-team-leader"
          />
          <Toggle
            label="Declares own cash"
            hint={form.onRoster ? "Declares their cash and card, if their section that day does" : "Declares their cash and card under My Cash"}
            checked={form.declaresCash}
            onChange={(declaresCash) => setForm({ ...form, declaresCash })}
            testId="role-declares-cash"
          />
        </div>
      </fieldset>

      {nothing && <p className="text-sm text-warning">People with this role can sign in but will not be able to open anything.</p>}

      <DialogFooter>
        <Button
          type="button"
          variant="outline"
          size="lg"
          disabled={action.pending}
          onClick={() => {
            clearDraft(draftKey);
            onClose();
          }}
        >
          Cancel
        </Button>
        <Button type="submit" size="lg" disabled={action.pending || !form.name.trim()} data-testid="role-save">
          {action.pending && <Loader2 className="animate-spin" />} {role ? "Save role" : "Create role"}
        </Button>
      </DialogFooter>
    </form>
  );
}

function Toggle({
  label,
  hint,
  checked,
  onChange,
  disabled,
  testId,
  icon,
  className,
}: {
  label: string;
  hint: string;
  checked: boolean;
  onChange: (on: boolean) => void;
  disabled?: boolean;
  testId: string;
  icon?: React.ReactNode;
  className?: string;
}) {
  return (
    <label className={cn("flex items-start gap-3 text-sm", disabled && "opacity-60", className)}>
      <Switch className="mt-0.5" checked={checked} onCheckedChange={onChange} disabled={disabled} data-testid={testId} aria-label={label} />
      <span className="min-w-0">
        <span className="flex items-center gap-1.5 font-medium">
          {icon}
          {label}
        </span>
        <span className="block text-xs text-muted-foreground">{hint}</span>
      </span>
    </label>
  );
}
