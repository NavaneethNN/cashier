"use client";

import { useEffect, useState } from "react";
import { Check, Copy, Eye, Loader2, Lock, Pencil, Plus, ShieldCheck, Trash2 } from "lucide-react";
import { cn } from "cn";
import { deleteRole, saveRole } from "@/actions/roles";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { Field } from "@kg/ui/field";
import { Badge } from "@kg/ui/badge";
import { Button } from "@kg/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@kg/ui/dialog";
import { Input } from "@kg/ui/input";
import { useAction } from "@/hooks/use-action";
import { ROLE_NAME_MAX } from "@/lib/constants";
import type { RoleView } from "@/lib/data/roles";
import { clearDraft, loadDraft, saveDraft, useHasDraft } from "@/lib/drafts";
import { type Access, type Area, AREA_GROUPS, AREAS, can, cleanAccess, type Level, openAreas } from "@/lib/permissions";
import type { SectionOption } from "@kg/qr/section-people";
import { LevelPicker, OrderSections, sectionList, Summary, Toggle, WORK } from "./access-fields";

type Form = { name: string } & Omit<Access, "isSuper">;

const EMPTY: Form = {
  name: "",
  permissions: {},
  onRoster: false,
  countsStock: false,
  declaresCash: false,
  teamLeader: false,
  locksStock: false,
  cancelsOrders: false,
  orderSections: [],
};
const formOf = (role: RoleView): Form => {
  const { permissions, onRoster, countsStock, declaresCash, teamLeader, locksStock, cancelsOrders, orderSections } = role.access;
  return { name: role.name, permissions, onRoster, countsStock, declaresCash, teamLeader, locksStock, cancelsOrders, orderSections };
};

const NEW_DRAFT = "role-new";
const editDraft = (role: RoleView) => `role:${role.id}`;
const copyDraft = (role: RoleView) => `role-copy:${role.id}`;

/** What is open: an existing role, or a new one (blank, or a copy of another). */
type Editing = { role: RoleView | null; start: Form; /** Where it is kept on the device until saved. */ draftKey: string };

export function RolesManager({ roles, sections }: { roles: RoleView[]; sections: SectionOption[] }) {
  const [editing, setEditing] = useState<Editing | null>(null);
  const hasDraft = useHasDraft(NEW_DRAFT);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="max-w-2xl space-y-1 text-sm text-muted-foreground">
          <p>
            <span className="font-medium text-foreground">No access</span> hides a page from someone&apos;s menu.{" "}
            <span className="font-medium text-foreground">Read only</span> lets them look and download.{" "}
            <span className="font-medium text-foreground">Edit</span> lets them change it too.
          </p>
          <p>
            {roles.length} {roles.length === 1 ? "role" : "roles"}. A change applies to everyone with the role straight away, except what was set for one
            person. Give people their role, or permissions of their own, in Staff.
          </p>
        </div>
        <Button size="lg" onClick={() => setEditing({ role: null, start: EMPTY, draftKey: NEW_DRAFT })} data-testid="role-add">
          <Plus /> {hasDraft ? "Continue new role (not saved)" : "New role"}
        </Button>
      </div>

      <ul className="grid gap-3 lg:grid-cols-2" data-testid="role-list">
        {roles.map((r) => (
          <RoleCard
            key={r.id}
            role={r}
            sections={sections}
            onEdit={() => setEditing({ role: r, start: formOf(r), draftKey: editDraft(r) })}
            onCopy={() => setEditing({ role: null, start: { ...formOf(r), name: "" }, draftKey: copyDraft(r) })}
          />
        ))}
      </ul>

      <Dialog open={editing !== null} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-2xl">
          {editing && <RoleForm key={editing.draftKey} {...editing} sections={sections} onClose={() => setEditing(null)} />}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function RoleCard({ role, sections, onEdit, onCopy }: { role: RoleView; sections: SectionOption[]; onEdit: () => void; onCopy: () => void }) {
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
    !a.isSuper && a.cancelsOrders && "Cancels QR orders",
    a.orderSections.length > 0 && `QR orders: ${sectionList(a.orderSections, sections)}`,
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

/** A new role or an edit. What is typed stays on this device until it is saved or cancelled. */
function RoleForm({ role, start, draftKey, sections, onClose }: Editing & { sections: SectionOption[]; onClose: () => void }) {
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
      return {
        ...f,
        permissions,
        locksStock: permissions.closing === "EDIT" && f.locksStock,
        cancelsOrders: permissions.qr_orders === "EDIT" && f.cancelsOrders,
      };
    });

  // What will be stored: switches that need another one are off without it.
  const access = cleanAccess({ ...form, isSuper: false });
  const changed = JSON.stringify(form) !== initial;

  return (
    <form
      className="grid gap-6"
      onSubmit={async (e) => {
        e.preventDefault();
        const { permissions, onRoster, countsStock, declaresCash, teamLeader, locksStock, cancelsOrders, orderSections } = access;
        const input = {
          name: form.name,
          permissions: permissions as Record<string, Level>,
          onRoster,
          countsStock,
          declaresCash,
          teamLeader,
          locksStock,
          cancelsOrders,
          orderSections,
        };
        if (await action.run(role ? { ...input, id: role.id, base: role.version } : input)) {
          clearDraft(draftKey);
          onClose();
        }
      }}
    >
      <DialogHeader>
        <DialogTitle>{role ? `Edit ${role.name}` : "New role"}</DialogTitle>
        <DialogDescription>
          Pick what people with this role can open. Each page says what Read only and Edit allow.
          {role && role.people > 0 && ` Saving applies to ${role.people} ${role.people === 1 ? "person" : "people"} straight away.`}
        </DialogDescription>
      </DialogHeader>

      <Field label="Role name" error={action.fieldErrors.name}>
        <Input
          className="h-10"
          value={form.name}
          maxLength={ROLE_NAME_MAX}
          onChange={(e) => setForm({ ...form, name: e.target.value })}
          autoComplete="off"
          required
          data-testid="role-name"
        />
      </Field>

      <section className="grid gap-3" aria-labelledby="role-work">
        <div>
          <h3 id="role-work" className="text-sm font-semibold">
            Floor work
          </h3>
          <p className="text-xs text-muted-foreground">For people who work in the sections. Office staff usually need only Declares own cash.</p>
        </div>
        <div className="grid gap-4 rounded-xl border p-3">
          <Toggle
            label="On the Duty Roster"
            hint={WORK.onRoster}
            checked={form.onRoster}
            onChange={(onRoster) =>
              setForm({
                ...form,
                onRoster,
                countsStock: onRoster && form.countsStock,
                teamLeader: onRoster && form.teamLeader,
              })
            }
            testId="role-on-roster"
          />
          <Toggle
            label="Counts stock"
            hint={form.onRoster ? WORK.countsStock : "Turn on On the Duty Roster first."}
            checked={access.countsStock}
            disabled={!form.onRoster}
            onChange={(countsStock) => setForm({ ...form, countsStock })}
            testId="role-counts-stock"
          />
          <Toggle
            label="Team leader"
            hint={form.onRoster ? WORK.teamLeader : "Turn on On the Duty Roster first."}
            checked={access.teamLeader}
            disabled={!form.onRoster}
            onChange={(teamLeader) => setForm({ ...form, teamLeader })}
            testId="role-team-leader"
          />
          <Toggle
            label="Declares own cash"
            hint={form.onRoster ? `${WORK.declaresCash} Not on days their section takes no cash.` : `${WORK.declaresCash} They do it under My Cash.`}
            checked={form.declaresCash}
            onChange={(declaresCash) => setForm({ ...form, declaresCash })}
            testId="role-declares-cash"
          />
        </div>
      </section>

      {AREA_GROUPS.map((g) => (
        <section key={g.key} className="grid gap-3" aria-labelledby={`role-group-${g.key}`}>
          <h3 id={`role-group-${g.key}`} className="text-sm font-semibold">
            {g.label}
          </h3>
          <div className="divide-y rounded-xl border">
            {AREAS.filter((a) => a.group === g.key).map((a) => (
              <AreaRow
                key={a.key}
                area={a}
                level={form.permissions[a.key] ?? null}
                onLevel={(level) => setLevel(a.key, level)}
                extra={
                  a.key === "closing" && form.permissions.closing === "EDIT" ? (
                    <Toggle
                      label="Can lock and unlock"
                      hint={WORK.locksStock}
                      checked={form.locksStock}
                      onChange={(locksStock) => setForm({ ...form, locksStock })}
                      testId="role-locks-stock"
                      icon={<Lock className="size-3.5" />}
                    />
                  ) : a.key === "qr_orders" && form.permissions.qr_orders ? (
                    <>
                      <OrderSections
                        picked={form.orderSections}
                        sections={sections}
                        onRoster={form.onRoster}
                        onChange={(orderSections) => setForm({ ...form, orderSections })}
                      />
                      {form.permissions.qr_orders === "EDIT" && (
                        <Toggle
                          label="Can cancel orders"
                          hint={WORK.cancelsOrders}
                          checked={form.cancelsOrders}
                          onChange={(cancelsOrders) => setForm({ ...form, cancelsOrders })}
                          testId="role-cancels-orders"
                        />
                      )}
                    </>
                  ) : null
                }
              />
            ))}
          </div>
        </section>
      ))}

      <Summary access={access} sections={sections} />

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
        <Button type="submit" size="lg" disabled={action.pending || !form.name.trim() || (role !== null && !changed)} data-testid="role-save">
          {action.pending && <Loader2 className="animate-spin" />} {role ? "Save role" : "Create role"}
        </Button>
      </DialogFooter>
    </form>
  );
}

/** One page: its three levels, and what Read only and Edit each allow there, so the choice is clear before it is made. */
function AreaRow({
  area: a,
  level,
  onLevel,
  extra,
}: {
  area: (typeof AREAS)[number];
  level: Level | null;
  onLevel: (level: Level | null) => void;
  extra: React.ReactNode;
}) {
  const change = "change" in a ? a.change : null;
  return (
    <div className="grid gap-2.5 p-3" data-testid={`role-area-${a.key}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-medium">{a.label}</p>
        <LevelPicker area={a} level={level} onLevel={onLevel} />
      </div>
      <dl className="grid gap-1 text-xs">
        <LevelLine term="Read only" on={level !== null} text={a.read} />
        {change && <LevelLine term="Edit" on={level === "EDIT"} text={`Also: ${change}`} />}
      </dl>
      {!change && <p className="text-xs text-muted-foreground">This page is only looked at: there is nothing to change on it.</p>}
      {extra}
    </div>
  );
}

/** What a level allows: in full colour once the role has it, muted until then. */
function LevelLine({ term, on, text }: { term: string; on: boolean; text: string }) {
  return (
    <div className={cn("grid grid-cols-[4.5rem_1fr] gap-2", on ? "text-foreground" : "text-muted-foreground")}>
      <dt className={cn("flex items-start gap-1 font-medium", on && "text-primary")}>
        {on && <Check className="mt-px size-3 shrink-0" aria-hidden />}
        {term}
      </dt>
      <dd>{text}</dd>
    </div>
  );
}
