"use client";

import { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import { Check, CircleAlert, Copy, KeyRound, ListRestart, Loader2, Pencil, Plus, Search, ShieldCheck, UserPlus, Users, X } from "lucide-react";
import { toast } from "sonner";
import { cn } from "cn";
import { type AddedStaff, addStaff, resetAllStaffPins, resetStaffPin, setStaffPin, setStaffActive, updateStaff } from "@/actions/staff";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { Field } from "@kg/ui/field";
import { Badge } from "@kg/ui/badge";
import { Button } from "@kg/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@kg/ui/dialog";
import { Input } from "@kg/ui/input";
import { NativeSelect } from "@kg/ui/native-select";
import { Switch } from "@kg/ui/switch";
import { usePermit } from "@/components/permit";
import { useAction } from "@/hooks/use-action";
import { STAFF_NAME_MAX } from "@/lib/constants";
import { clearDraft, loadDraft, saveDraft, useHasDraft } from "@/lib/drafts";
import { splitVistaUser } from "@/lib/staff-ids";
import type { SectionOption } from "@kg/qr/section-people";
import { type PersonAccess, PersonPermissions } from "./person-access";

export type StaffRow = {
  id: string;
  username: string;
  fullName: string;
  roleId: string;
  roleName: string;
  look: RoleLook;
  isActive: boolean;
  /** False: new or reset; they choose a PIN at their next sign-in, or an admin sets it. */
  hasPin: boolean;
  /** Their role opens office areas, declares cash or changes QR orders: an admin sets their PIN, they never choose the first one. */
  adminSetsPin: boolean;
  /** This is the viewer's own account. */
  self: boolean;
  /** The viewer may change this account. */
  manageable: boolean;
  pinChangedAt: string;
  /** How many of their permissions differ from the role's. */
  changes: number;
  /** Their permissions, for a viewer who may change them (a super admin). */
  access: PersonAccess | null;
};
/** How a role's badge looks: opens office areas, a team leader, or other staff. */
export type RoleLook = "office" | "leader" | "staff";
/** A role the viewer may give. */
export type RoleOption = { id: string; name: string; adminSetsPin: boolean };

/** Unsaved rows of the Add staff form, kept on this device. */
const ADD_DRAFT = "staff-add";
/** Most people added in one go (as the server allows). */
const MAX_ADD = 50;

/** The roles this viewer can give, in picker order. */
const RoleOptions = createContext<RoleOption[]>([]);
/** The sections QR orders can be tied to. */
const OrderSectionOptions = createContext<SectionOption[]>([]);

/**
 * Staff list columns when there is room (by the list's own width): ID, name, role, PIN,
 * status, actions. Fixed widths, so every row and the headings line up. Narrower lists
 * stack role and PIN under the name.
 */
const LIST_COLUMNS = "@4xl:grid-cols-[3.5rem_minmax(0,1fr)_9rem_11.5rem_7rem_20rem] @4xl:gap-x-4";

/** Add staff columns: name, Vista ID, role and, with several rows, remove. */
const addColumns = (rows: number) => (rows > 1 ? "sm:grid-cols-[1fr_7rem_10rem_2.25rem]" : "sm:grid-cols-[1fr_7rem_10rem]");

/** Who sets the first PIN, for the roles in a list of new people. */
const firstPinNote = (own: boolean, admin: boolean) =>
  own && admin
    ? "People who only count stock choose their own PIN at first sign-in. For the others, set it with Set PIN."
    : admin
      ? "Give them a PIN with Set PIN before they sign in."
      : "They choose their own PIN at first sign-in.";

export function StaffManager({
  staff,
  takenIds,
  roles,
  sections,
  defaultRoleId,
}: {
  staff: StaffRow[];
  takenIds: string[];
  /** The roles the viewer may give. */
  roles: RoleOption[];
  sections: SectionOption[];
  defaultRoleId: string;
}) {
  const { canEdit } = usePermit();
  const [adding, setAdding] = useState(false);
  const [resettingAll, setResettingAll] = useState(false);
  const [query, setQuery] = useState("");
  const hasDraft = useHasDraft(ADD_DRAFT);
  const resetAll = useAction(resetAllStaffPins);
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? staff.filter((s) => s.fullName.toLowerCase().includes(q) || s.username.includes(q)) : staff;
  }, [staff, query]);
  // People per role, in the list's order.
  const perRole = new Map<string, number>();
  for (const s of staff) if (s.isActive) perRole.set(s.roleName, (perRole.get(s.roleName) ?? 0) + 1);
  const noPin = staff.filter((s) => s.isActive && !s.hasPin).length;
  // Reset all PINs is for people who choose their own; the others keep the one an admin set.
  const withPin = staff.filter((s) => s.hasPin && !s.adminSetsPin && s.manageable).length;

  return (
    <RoleOptions.Provider value={roles}>
      <OrderSectionOptions.Provider value={sections}>
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-48 flex-1 sm:max-w-xs">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search name or ID" className="h-10 pl-8" aria-label="Search staff" />
            </div>
            <p className="text-sm text-muted-foreground">
              {[...perRole].map(([name, n]) => `${n} ${name}`).join(" · ")}
              {noPin > 0 && (
                <span className="text-warning" data-testid="staff-no-pin-count">
                  {" "}
                  · {noPin} without a PIN
                </span>
              )}
            </p>
            {canEdit && (
              <div className="ml-auto flex flex-wrap gap-2">
                {withPin > 0 && (
                  <Button variant="outline" size="lg" onClick={() => setResettingAll(true)} data-testid="staff-reset-all">
                    <ListRestart /> Reset all PINs
                  </Button>
                )}
                <Button size="lg" onClick={() => setAdding(true)} data-testid="staff-add">
                  <UserPlus /> {hasDraft ? "Continue adding (not saved)" : "Add staff"}
                </Button>
              </div>
            )}
          </div>

          {staff.length === 0 ? (
            <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed p-10 text-center">
              <Users className="size-8 text-muted-foreground" />
              <p className="font-medium">No staff yet</p>
            </div>
          ) : (
            <div className="@container overflow-hidden rounded-2xl border bg-card">
              <div
                className={cn("hidden items-center border-b bg-muted/50 px-4 py-2.5 text-xs font-medium text-muted-foreground @4xl:grid", LIST_COLUMNS)}
                data-testid="staff-list-head"
                aria-hidden
              >
                <span>Staff ID</span>
                <span>Name</span>
                <span>Role</span>
                <span>PIN</span>
                <span>Status</span>
                <span>{canEdit && "Actions"}</span>
              </div>
              <ul className="divide-y">
                {shown.map((s) => (
                  <StaffItem key={s.id} staff={s} />
                ))}
                {shown.length === 0 && <li className="p-6 text-center text-sm text-muted-foreground">No match.</li>}
              </ul>
            </div>
          )}

          <Dialog open={adding} onOpenChange={setAdding}>
            <DialogContent className="sm:max-w-2xl">
              {adding && <AddStaff takenIds={takenIds} defaultRoleId={defaultRoleId} onClose={() => setAdding(false)} />}
            </DialogContent>
          </Dialog>

          <ConfirmDialog
            open={resettingAll}
            onOpenChange={setResettingAll}
            title={`Reset all ${withPin} PIN${withPin === 1 ? "" : "s"}?`}
            description="Everyone who chooses their own PIN is signed out and sets a new one at next sign-in. PINs set by an admin stay."
            confirmLabel="Reset all PINs"
            destructive
            pending={resetAll.pending}
            onConfirm={async () => {
              if (await resetAll.run()) setResettingAll(false);
            }}
          />
        </div>
      </OrderSectionOptions.Provider>
    </RoleOptions.Provider>
  );
}

const BADGE: Record<RoleLook, { variant: "default" | "secondary" | "outline"; className?: string }> = {
  office: { variant: "outline", className: "border-violet-300 bg-violet-50 text-violet-800" },
  leader: { variant: "default" },
  staff: { variant: "secondary" },
};

function RoleBadge({ name, look }: { name: string; look: RoleLook }) {
  return (
    <Badge variant={BADGE[look].variant} className={cn("max-w-full", BADGE[look].className)} title={name}>
      <span className="truncate">{name}</span>
    </Badge>
  );
}

function StaffItem({ staff }: { staff: StaffRow }) {
  const [editing, setEditing] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [toggling, setToggling] = useState(false);
  const [settingPin, setSettingPin] = useState(false);
  const [permitting, setPermitting] = useState(false);
  const sections = useContext(OrderSectionOptions);
  const hasDraft = useHasDraft(`person-access:${staff.id}`, staff.access?.version);
  const toggle = useAction(setStaffActive);
  const reset = useAction(resetStaffPin);
  const { canEdit } = usePermit();
  const manageable = canEdit && staff.manageable;

  return (
    <li
      className={cn("grid grid-cols-[2.5rem_minmax(0,1fr)_auto] items-center gap-x-3 px-4 py-3", LIST_COLUMNS, !staff.isActive && "opacity-60")}
      data-testid={`staff-${staff.username}`}
    >
      <span className="font-mono text-sm font-semibold" data-col="id">
        {staff.username}
      </span>
      <div className="flex min-w-0 flex-col gap-1 @4xl:contents">
        <p className="font-medium break-words" data-col="name">
          {staff.fullName}
        </p>
        <div className="flex flex-col gap-1 @xl:flex-row @xl:items-center @4xl:contents">
          <span className="flex min-w-0 flex-col items-start gap-0.5 @xl:w-28 @4xl:w-auto" data-col="role">
            <RoleBadge name={staff.roleName} look={staff.look} />
            {staff.changes > 0 && (
              <span className="text-xs text-amber-800" data-testid="staff-changes">
                {staff.changes} own {staff.changes === 1 ? "permission" : "permissions"}
              </span>
            )}
          </span>
          <span className="text-xs text-muted-foreground tabular-nums" data-col="pin">
            {staff.hasPin ? (
              <>PIN set {staff.pinChangedAt}</>
            ) : (
              <span className="font-medium text-warning" data-testid="staff-pin-pending">
                PIN not set
              </span>
            )}
          </span>
        </div>
      </div>
      <div className="flex items-center gap-3 @4xl:contents">
        {manageable ? (
          <label className="flex items-center gap-2 text-xs text-muted-foreground" data-col="status">
            <Switch checked={staff.isActive} onCheckedChange={() => setToggling(true)} aria-label={`Enable ${staff.fullName}`} />
            <span className="hidden w-12 @xl:inline">{staff.isActive ? "Enabled" : "Disabled"}</span>
          </label>
        ) : (
          <span className="text-xs text-muted-foreground" data-col="status">
            {staff.isActive ? "Enabled" : "Disabled"}
          </span>
        )}
        {manageable ? (
          <div className="flex items-center gap-2" data-col="actions">
            <Button variant="outline" size="sm" className="@xl:w-20" onClick={() => setEditing(true)} aria-label={`Edit ${staff.fullName}`}>
              <Pencil /> <span className="hidden @xl:inline">Edit</span>
            </Button>
            {staff.access && (
              <Button
                variant="outline"
                size="sm"
                className="@xl:w-28"
                onClick={() => setPermitting(true)}
                aria-label={`Permissions of ${staff.fullName}`}
                title={hasDraft ? "Not saved yet" : undefined}
              >
                <ShieldCheck className={cn(hasDraft && "text-warning")} /> <span className="hidden @xl:inline">Permissions</span>
              </Button>
            )}
            {staff.adminSetsPin ? (
              <Button variant="outline" size="sm" className="@xl:w-26" onClick={() => setSettingPin(true)} aria-label={`Set PIN for ${staff.fullName}`}>
                <KeyRound /> <span className="hidden @xl:inline">Set PIN</span>
              </Button>
            ) : (
              <Button
                variant="outline"
                size="sm"
                className="@xl:w-26"
                onClick={() => setResetting(true)}
                disabled={!staff.hasPin}
                title={staff.hasPin ? undefined : "No PIN set"}
                aria-label={`Reset PIN for ${staff.fullName}`}
              >
                <KeyRound /> <span className="hidden @xl:inline">Reset PIN</span>
              </Button>
            )}
          </div>
        ) : (
          <span className="hidden text-xs text-muted-foreground @xl:inline" data-col="actions" data-testid="staff-not-manageable">
            {staff.self ? "You" : canEdit ? "Managed by a super admin" : ""}
          </span>
        )}
      </div>

      <Dialog open={editing} onOpenChange={setEditing}>
        <DialogContent>{editing && <EditStaff staff={staff} onClose={() => setEditing(false)} />}</DialogContent>
      </Dialog>

      <Dialog open={permitting} onOpenChange={setPermitting}>
        <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-2xl">
          {permitting && staff.access && <PersonPermissions person={staff} access={staff.access} sections={sections} onClose={() => setPermitting(false)} />}
        </DialogContent>
      </Dialog>

      <Dialog open={settingPin} onOpenChange={setSettingPin}>
        <DialogContent>{settingPin && <SetPin staff={staff} onClose={() => setSettingPin(false)} />}</DialogContent>
      </Dialog>

      <ConfirmDialog
        open={resetting}
        onOpenChange={setResetting}
        title={`Reset ${staff.fullName}'s PIN?`}
        description="They are signed out and set a new PIN at next sign-in."
        confirmLabel="Reset PIN"
        pending={reset.pending}
        onConfirm={async () => {
          if (await reset.run({ userId: staff.id })) setResetting(false);
        }}
      />

      <ConfirmDialog
        open={toggling}
        onOpenChange={setToggling}
        title={staff.isActive ? `Disable ${staff.fullName}?` : `Enable ${staff.fullName}?`}
        description={staff.isActive ? "They are signed out and cannot sign in." : "They can sign in again."}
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

function RoleSelect({ value, onChange, label = "Role", className }: { value: string; onChange: (roleId: string) => void; label?: string; className?: string }) {
  const roles = useContext(RoleOptions);
  return (
    <NativeSelect className={className} aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
      {roles.map((r) => (
        <option key={r.id} value={r.id}>
          {r.name}
        </option>
      ))}
    </NativeSelect>
  );
}

/** One person on the Add staff form. */
type NewRow = { key: string; fullName: string; username: string; roleId: string };
type RowErrors = Partial<Record<"fullName" | "username" | "roleId", string>>;

let rowSeq = 0;
const rowKey = () => `r${Date.now().toString(36)}${(rowSeq++).toString(36)}`;

function isNewRows(v: unknown): v is NewRow[] {
  return Array.isArray(v) && v.length > 0 && v.every((r) => r && typeof r.key === "string" && typeof r.fullName === "string" && typeof r.username === "string");
}

/**
 * Adds any number of people at once: a name, a Vista ID and a role per row. The Vista ID
 * (their Vista user ID) becomes their Staff ID, so they sign in to both with one number;
 * left blank, the server gives an automatic one (8001 upwards). Pasting several lines makes
 * a row for each, and a line copied from Vista ("GOKUL S (6022)") fills both name and
 * Vista ID; Enter goes to the next row. Rows left without a name are skipped. Nothing is
 * saved until "Add"; until then the rows stay on this device.
 */
function AddStaff({ takenIds, defaultRoleId, onClose }: { takenIds: string[]; defaultRoleId: string; onClose: () => void }) {
  const roles = useContext(RoleOptions);
  const [rows, setRows] = useState<NewRow[]>(() => {
    const draft = loadDraft<unknown>(ADD_DRAFT);
    if (isNewRows(draft)) return draft.map((r) => (roles.some((o) => o.id === r.roleId) ? r : { ...r, roleId: defaultRoleId }));
    return [{ key: rowKey(), fullName: "", username: "", roleId: defaultRoleId }];
  });
  const [errors, setErrors] = useState<Record<string, RowErrors>>({});
  const [pending, setPending] = useState(false);
  const [added, setAdded] = useState<AddedStaff[] | null>(null);
  const nameInputs = useRef(new Map<string, HTMLInputElement>());
  /** The row whose name field gets the focus after the next render. */
  const focusNext = useRef<string | null>(null);
  const focusRow = (key: string) => {
    const input = nameInputs.current.get(key);
    if (input) input.focus();
    else focusNext.current = key;
  };

  useEffect(() => {
    if (added) return;
    if (rows.some((r) => r.fullName.trim())) saveDraft(ADD_DRAFT, rows);
    else clearDraft(ADD_DRAFT);
  }, [rows, added]);

  useEffect(() => {
    if (!focusNext.current) return;
    nameInputs.current.get(focusNext.current)?.focus();
    focusNext.current = null;
  });

  const taken = useMemo(() => new Set(takenIds), [takenIds]);

  /** New rows after `index`: a name and, when the line gives one, its Vista ID. */
  const insertRows = (current: NewRow[], index: number, lines: string[]): NewRow[] => {
    const room = MAX_ADD - current.length;
    const fresh = lines
      .slice(0, Math.max(room, 0))
      .map((line) => ({ key: rowKey(), ...splitVistaUser(line), roleId: current[index]?.roleId ?? defaultRoleId }) satisfies NewRow);
    return [...current.slice(0, index + 1), ...fresh, ...current.slice(index + 1)];
  };

  const update = (key: string, patch: Partial<NewRow>) => {
    setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));
    setErrors((e) => {
      const fields = Object.keys(patch) as (keyof RowErrors)[];
      if (!e[key] || !fields.some((f) => e[key][f])) return e;
      const next = { ...e[key] };
      for (const f of fields) delete next[f];
      return { ...e, [key]: next };
    });
  };

  const addRow = (after: number = rows.length - 1) => {
    if (rows.length >= MAX_ADD) return;
    const next = insertRows(rows, after, [""]);
    setRows(next);
    focusRow(next[after + 1].key);
  };

  const removeRow = (key: string) => {
    setRows((rs) => (rs.length > 1 ? rs.filter((r) => r.key !== key) : rs));
    setErrors((e) => {
      const next = { ...e };
      delete next[key];
      return next;
    });
  };

  /** Blank Vista IDs (automatic ones) for the rows whose ID cannot be used. */
  const autoIds = () => {
    setRows((rs) => rs.map((r) => (errors[r.key]?.username || taken.has(r.username) ? { ...r, username: "" } : r)));
    setErrors((e) => Object.fromEntries(Object.entries(e).map(([k, v]) => [k, { ...v, username: undefined }])));
  };

  const people = rows.filter((r) => r.fullName.trim());
  const idErrors = Object.values(errors).some((e) => e.username) || people.some((r) => taken.has(r.username));

  async function submit() {
    if (people.length === 0) {
      toast.error("Type at least one name.");
      return;
    }
    setPending(true);
    try {
      const result = await addStaff({
        people: people.map((r) => ({ fullName: r.fullName, username: r.username, roleId: r.roleId })),
      }).catch(() => null);
      if (!result) return void toast.error("Could not reach the server. Try again.");
      if (!result.ok) {
        const byRow: Record<string, RowErrors> = {};
        for (const [path, message] of Object.entries(result.fieldErrors ?? {})) {
          const m = /^people\.(\d+)\.(fullName|username|roleId)$/.exec(path);
          const row = m ? people[Number(m[1])] : undefined;
          if (row) byRow[row.key] = { ...byRow[row.key], [m![2]]: message };
        }
        setErrors(byRow);
        return void toast.error(result.error);
      }
      clearDraft(ADD_DRAFT);
      setAdded(result.data!.added);
    } finally {
      setPending(false);
    }
  }

  const setsPin = (roleId: string) => roles.find((o) => o.id === roleId)?.adminSetsPin ?? false;

  if (added) return <AddedList added={added} onDone={onClose} />;

  return (
    <form
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <DialogHeader>
        <DialogTitle>Add staff</DialogTitle>
        <DialogDescription>
          Use each person&apos;s Vista user ID, or leave it blank for an automatic one. To add several people, paste a list of names.
        </DialogDescription>
      </DialogHeader>

      {/* The headings scroll in the same box as the rows, so the columns line up with a scrollbar too. */}
      <div className="-m-1 max-h-[55vh] overflow-y-auto p-1">
        <div className={cn("sticky -top-1 z-10 hidden gap-2 bg-popover pb-1 text-xs font-medium text-muted-foreground sm:grid", addColumns(rows.length))}>
          <span>Full name</span>
          <span>Vista ID</span>
          <span>Role</span>
        </div>
        <ol className="grid gap-2 sm:pt-1" data-testid="staff-add-rows">
          {rows.map((row, i) => {
            const err = errors[row.key] ?? {};
            return (
              <li
                key={row.key}
                className={cn(
                  "grid grid-cols-[1fr_1fr_2.25rem] gap-2 rounded-xl border p-2 sm:items-start sm:rounded-none sm:border-0 sm:p-0",
                  addColumns(rows.length),
                )}
                data-testid="staff-add-row"
              >
                <div className={cn("grid content-start gap-1 sm:col-span-1", rows.length > 1 ? "col-span-2" : "col-span-3")}>
                  <Input
                    ref={(el) => {
                      if (el) nameInputs.current.set(row.key, el);
                      else nameInputs.current.delete(row.key);
                    }}
                    className="h-10"
                    value={row.fullName}
                    maxLength={STAFF_NAME_MAX}
                    placeholder="Full name"
                    aria-label={`Full name ${i + 1}`}
                    aria-invalid={Boolean(err.fullName)}
                    autoComplete="off"
                    autoFocus={i === rows.length - 1 && !row.fullName}
                    onChange={(e) => update(row.key, { fullName: e.target.value })}
                    onKeyDown={(e) => {
                      if (e.key !== "Enter") return;
                      e.preventDefault();
                      if (i < rows.length - 1) focusRow(rows[i + 1].key);
                      else if (row.fullName.trim()) addRow(i);
                    }}
                    onPaste={(e) => {
                      const lines = e.clipboardData
                        .getData("text")
                        .split(/\r?\n/)
                        .map((l) => l.trim())
                        .filter(Boolean);
                      if (lines.length < 2) return;
                      e.preventDefault();
                      const [first, ...rest] = row.fullName.trim() ? ["", ...lines] : lines;
                      const head = first ? splitVistaUser(first) : null;
                      const base = rows.map((r) => (r.key === row.key && head ? { ...r, fullName: head.fullName, username: head.username || r.username } : r));
                      const next = insertRows(base, i, rest);
                      setRows(next);
                      if (next.length - rows.length < rest.length) toast.error(`At most ${MAX_ADD} people at a time: the rest were left out.`);
                    }}
                  />
                  {err.fullName && <p className="text-xs text-destructive">{err.fullName}</p>}
                </div>
                <div className="relative order-1 grid content-start gap-1 sm:order-none">
                  <span className="pointer-events-none absolute top-0 left-2.5 flex h-10 items-center text-xs text-muted-foreground sm:hidden" aria-hidden>
                    Vista
                  </span>
                  <Input
                    className="h-10 pl-12 font-mono tracking-widest placeholder:font-sans placeholder:tracking-normal sm:pl-2.5"
                    inputMode="numeric"
                    pattern="\d{4}"
                    maxLength={4}
                    value={row.username}
                    placeholder="Auto"
                    aria-label={`Vista ID ${i + 1}`}
                    aria-invalid={Boolean(err.username) || taken.has(row.username)}
                    autoComplete="off"
                    onChange={(e) => update(row.key, { username: e.target.value.replace(/\D/g, "").slice(0, 4) })}
                    onKeyDown={(e) => {
                      // Like the name: Enter moves on instead of saving everyone.
                      if (e.key !== "Enter") return;
                      e.preventDefault();
                      if (i < rows.length - 1) focusRow(rows[i + 1].key);
                      else if (row.fullName.trim()) addRow(i);
                    }}
                  />
                  {(err.username || taken.has(row.username)) && <p className="text-xs text-destructive">{err.username ?? "Already in use"}</p>}
                </div>
                <div className="order-1 col-span-2 grid content-start gap-1 sm:order-none sm:col-span-1">
                  <RoleSelect
                    className="[&>select]:h-10 [&>select]:bg-transparent"
                    label={`Role ${i + 1}`}
                    value={row.roleId}
                    onChange={(roleId) => update(row.key, { roleId })}
                  />
                  {err.roleId && <p className="text-xs text-destructive">{err.roleId}</p>}
                </div>
                {rows.length > 1 && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-lg"
                    className="mt-0.5 text-muted-foreground"
                    onClick={() => removeRow(row.key)}
                    aria-label={`Remove row ${i + 1}`}
                  >
                    <X />
                  </Button>
                )}
              </li>
            );
          })}
        </ol>
      </div>

      {idErrors && (
        <Button type="button" variant="outline" className="justify-self-start" onClick={autoIds}>
          <CircleAlert /> Use automatic IDs
        </Button>
      )}

      <p className="text-xs text-muted-foreground" data-testid="staff-add-pin-note">
        {firstPinNote(
          rows.some((r) => !setsPin(r.roleId)),
          rows.some((r) => setsPin(r.roleId)),
        )}
      </p>

      <DialogFooter className="flex-row items-center justify-end">
        <Button
          type="button"
          variant="outline"
          size="lg"
          className="mr-auto"
          onClick={() => addRow()}
          disabled={pending || rows.length >= MAX_ADD}
          data-testid="staff-add-row-button"
        >
          <Plus /> Add row
        </Button>
        <Button
          type="button"
          variant="outline"
          size="lg"
          disabled={pending}
          onClick={() => {
            clearDraft(ADD_DRAFT);
            onClose();
          }}
        >
          Cancel
        </Button>
        <Button type="submit" size="lg" disabled={pending || people.length === 0} data-testid="staff-add-save">
          {pending ? <Loader2 className="animate-spin" /> : <UserPlus className="hidden sm:block" />} Add{" "}
          {people.length > 1 ? `${people.length} staff` : "staff"}
        </Button>
      </DialogFooter>
    </form>
  );
}

/** Who was added and their Staff IDs, with a copy button for passing them on. */
function AddedList({ added, onDone }: { added: AddedStaff[]; onDone: () => void }) {
  const note = firstPinNote(
    added.some((a) => !a.adminSetsPin),
    added.some((a) => a.adminSetsPin),
  );
  const [copied, setCopied] = useState(false);
  const text = [...added.map((a) => `${a.fullName} — Staff ID ${a.username}`), "", note].join("\n");
  return (
    <div className="grid gap-4">
      <DialogHeader>
        <DialogTitle>
          {added.length} {added.length === 1 ? "person" : "people"} added
        </DialogTitle>
        <DialogDescription>{note}</DialogDescription>
      </DialogHeader>
      <ul className="max-h-[55vh] divide-y overflow-y-auto rounded-xl border" data-testid="staff-added">
        {added.map((a) => (
          <li key={a.username} className="flex items-center gap-3 px-3 py-2">
            <span className="font-mono text-xl font-semibold tracking-widest">{a.username}</span>
            <span className="min-w-0 flex-1 truncate font-medium">{a.fullName}</span>
            <Badge variant="secondary">{a.roleName}</Badge>
          </li>
        ))}
      </ul>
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
              toast.error("Copy failed — please note the Staff IDs down.");
            }
          }}
        >
          {copied ? <Check /> : <Copy />} {copied ? "Copied" : "Copy list"}
        </Button>
        <Button type="button" size="lg" onClick={onDone}>
          Done
        </Button>
      </DialogFooter>
    </div>
  );
}

/** An admin sets the PIN of someone whose role needs it (pinSetByAdmin); they never choose their first PIN at sign-in. */
function SetPin({ staff, onClose }: { staff: StaffRow; onClose: () => void }) {
  const [pin, setPin] = useState("");
  const action = useAction(setStaffPin);
  return (
    <form
      className="grid gap-4"
      onSubmit={async (e) => {
        e.preventDefault();
        if (await action.run({ userId: staff.id, pin })) onClose();
      }}
    >
      <DialogHeader>
        <DialogTitle>Set a PIN for {staff.fullName}</DialogTitle>
        <DialogDescription>Tell them this PIN in person. They are signed out everywhere and can change it after signing in.</DialogDescription>
      </DialogHeader>
      <Field label="New 4-digit PIN" error={action.fieldErrors.pin}>
        <Input
          className="h-11 font-mono tracking-widest"
          inputMode="numeric"
          autoComplete="off"
          pattern="[0-9]{4}"
          maxLength={4}
          value={pin}
          onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 4))}
          required
          autoFocus
        />
      </Field>
      <DialogFooter>
        <Button type="button" variant="outline" size="lg" onClick={onClose} disabled={action.pending}>
          Cancel
        </Button>
        <Button type="submit" size="lg" disabled={action.pending || pin.length !== 4}>
          {action.pending && <Loader2 className="animate-spin" />} Set PIN
        </Button>
      </DialogFooter>
    </form>
  );
}

function EditStaff({ staff, onClose }: { staff: StaffRow; onClose: () => void }) {
  const [form, setForm] = useState({ fullName: staff.fullName, roleId: staff.roleId, username: staff.username });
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
          Staff ID <span className="font-mono">{staff.username}</span>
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
      <Field label="Staff ID (Vista user ID)" error={action.fieldErrors.username}>
        <Input
          className="h-11 font-mono tracking-widest"
          inputMode="numeric"
          autoComplete="off"
          pattern="[0-9]{4}"
          maxLength={4}
          value={form.username}
          onChange={(e) => setForm({ ...form, username: e.target.value.replace(/\D/g, "").slice(0, 4) })}
          required
        />
      </Field>
      {form.username !== staff.username && (
        <p className="-mt-2 text-xs text-muted-foreground" data-testid="staff-id-change-note">
          They will sign in with {form.username || "the new ID"} and keep their PIN.
        </p>
      )}
      <div className="grid gap-1.5">
        <p className="text-sm font-medium">Role</p>
        <RoleSelect className="[&>select]:h-11 [&>select]:bg-transparent" value={form.roleId} onChange={(roleId) => setForm({ ...form, roleId })} />
        {form.roleId !== staff.roleId && staff.changes > 0 && (
          <p className="text-xs text-muted-foreground" data-testid="staff-keeps-changes">
            Permissions set for them alone stay with the new role. A super admin can reset them under Permissions.
          </p>
        )}
      </div>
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
