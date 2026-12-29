"use client";

import { useEffect, useState } from "react";
import { Loader2, Lock, RotateCcw } from "lucide-react";
import { cn } from "cn";
import { LevelPicker, OrderSections, sectionList, Summary, Toggle, WORK } from "@/app/admin/roles/access-fields";
import { saveStaffAccess } from "@/actions/staff";
import { Button } from "@kg/ui/button";
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@kg/ui/dialog";
import { useAction } from "@/hooks/use-action";
import { clearDraft, loadDraft, saveDraft } from "@/lib/drafts";
import { type Access, type Area, AREA_GROUPS, AREAS, changesFrom, cleanAccess, countChanges, type Level, type PersonSwitch } from "@/lib/permissions";
import type { SectionOption } from "@kg/qr/section-people";

/** What a super admin's screen needs to set one person's permissions. */
export type PersonAccess = { role: Access; now: Access; version: string };

type Form = Omit<Access, "isSuper" | "onRoster">;
const formOf = ({ permissions, countsStock, teamLeader, declaresCash, locksStock, cancelsOrders, orderSections }: Access): Form => ({
  permissions,
  countsStock,
  teamLeader,
  declaresCash,
  locksStock,
  cancelsOrders,
  orderSections,
});

const LEVEL_NAME: Record<Level, string> = { READ: "Read only", EDIT: "Edit" };
const levelName = (level: Level | undefined) => (level ? LEVEL_NAME[level] : "No access");
const onOff = (on: boolean) => (on ? "On" : "Off");

/**
 * One person's permissions: their role's to start with, and anything can be raised or lowered for
 * them alone. Whatever equals the role follows it. Unsaved choices stay on this device.
 */
export function PersonPermissions({
  person,
  access,
  sections,
  onClose,
}: {
  person: { id: string; fullName: string; roleName: string };
  access: PersonAccess;
  sections: SectionOption[];
  onClose: () => void;
}) {
  const { role, now, version } = access;
  const draftKey = `person-access:${person.id}`;
  const [form, setForm] = useState<Form>(() => {
    const start = formOf(now);
    const draft = loadDraft<Partial<Form>>(draftKey, version);
    return draft ? { ...start, ...draft, permissions: { ...draft.permissions } } : start;
  });
  const [initial] = useState(() => JSON.stringify(formOf(now)));
  const action = useAction(saveStaffAccess);
  const edited = JSON.stringify(form) !== initial;

  useEffect(() => {
    if (edited) saveDraft(draftKey, form, version);
    else clearDraft(draftKey);
  }, [edited, form, draftKey, version]);

  const wanted = cleanAccess({ ...form, isSuper: false, onRoster: role.onRoster });
  const changes = changesFrom(role, wanted);
  const count = countChanges(changes);
  const setLevel = (area: Area, level: Level | null) =>
    setForm((f) => {
      const permissions = { ...f.permissions };
      if (level) permissions[area] = level;
      else delete permissions[area];
      return { ...f, permissions };
    });
  const set = (key: PersonSwitch, on: boolean) => setForm((f) => ({ ...f, [key]: on }));
  const note = (key: PersonSwitch) => changes?.[key] !== undefined && <Changed role={onOff(role[key])} onUndo={() => set(key, role[key])} />;

  return (
    <form
      className="grid gap-5"
      onSubmit={async (e) => {
        e.preventDefault();
        const { permissions, countsStock, teamLeader, declaresCash, locksStock, cancelsOrders, orderSections } = wanted;
        const input = {
          userId: person.id,
          base: version,
          permissions: permissions as Record<string, Level>,
          countsStock,
          teamLeader,
          declaresCash,
          locksStock,
          cancelsOrders,
          orderSections,
        };
        if (await action.run(input)) {
          clearDraft(draftKey);
          onClose();
        }
      }}
    >
      <DialogHeader>
        <DialogTitle>{person.fullName}&apos;s permissions</DialogTitle>
        <DialogDescription>Change only what should be different for this person. Everything else follows the {person.roleName} role.</DialogDescription>
      </DialogHeader>

      <div className="flex min-h-13 flex-wrap items-center justify-between gap-2 rounded-xl border bg-muted/40 px-3 py-2 text-sm" data-testid="person-changes">
        <p className="font-medium">{count === 0 ? `Same as ${person.roleName}` : `${count} ${count === 1 ? "change" : "changes"} from ${person.roleName}`}</p>
        {count > 0 && (
          <Button type="button" variant="outline" size="sm" onClick={() => setForm(formOf(role))} data-testid="person-reset">
            <RotateCcw /> Reset to role
          </Button>
        )}
      </div>

      <section className="grid gap-2" aria-labelledby="person-work">
        <h3 id="person-work" className="text-sm font-semibold">
          Floor work
        </h3>
        <div className="divide-y rounded-xl border">
          {role.onRoster && (
            <>
              <Row changed={changes?.countsStock !== undefined}>
                <Toggle
                  label="Counts stock"
                  hint={WORK.countsStock}
                  checked={form.countsStock}
                  onChange={(on) => set("countsStock", on)}
                  testId="person-counts-stock"
                />
                {note("countsStock")}
              </Row>
              <Row changed={changes?.teamLeader !== undefined}>
                <Toggle
                  label="Team leader"
                  hint={WORK.teamLeader}
                  checked={form.teamLeader}
                  onChange={(on) => set("teamLeader", on)}
                  testId="person-team-leader"
                />
                {note("teamLeader")}
              </Row>
            </>
          )}
          <Row changed={changes?.declaresCash !== undefined}>
            <Toggle
              label="Declares own cash"
              hint={WORK.declaresCash}
              checked={form.declaresCash}
              onChange={(on) => set("declaresCash", on)}
              testId="person-declares-cash"
            />
            {note("declaresCash")}
          </Row>
        </div>
        <p className="text-xs text-muted-foreground">
          {role.onRoster
            ? "Being on the Duty Roster comes from the role."
            : "The role isn't on the Duty Roster, so counting stock and team leader don't apply."}
        </p>
      </section>

      {AREA_GROUPS.map((g) => (
        <section key={g.key} className="grid gap-2" aria-labelledby={`person-group-${g.key}`}>
          <h3 id={`person-group-${g.key}`} className="text-sm font-semibold">
            {g.label}
          </h3>
          <div className="divide-y rounded-xl border">
            {AREAS.filter((a) => a.group === g.key).map((a) => {
              const level = form.permissions[a.key];
              const changed = changes?.permissions?.[a.key] !== undefined;
              return (
                <Row key={a.key} changed={changed} testId={`person-area-${a.key}`}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-40 flex-1">
                      <p className="text-sm font-medium">{a.label}</p>
                      <p className="text-xs text-muted-foreground">{a.hint}</p>
                    </div>
                    <LevelPicker area={a} level={level ?? null} onLevel={(l) => setLevel(a.key, l)} />
                  </div>
                  {changed && <Changed role={levelName(role.permissions[a.key])} onUndo={() => setLevel(a.key, role.permissions[a.key] ?? null)} />}
                  {a.key === "closing" && level === "EDIT" && (
                    <>
                      <Toggle
                        label="Can lock and unlock"
                        hint={WORK.locksStock}
                        checked={form.locksStock}
                        onChange={(on) => set("locksStock", on)}
                        testId="person-locks-stock"
                        icon={<Lock className="size-3.5" />}
                      />
                      {note("locksStock")}
                    </>
                  )}
                  {a.key === "qr_orders" && level && (
                    <>
                      <OrderSections
                        picked={form.orderSections}
                        sections={sections}
                        onRoster={role.onRoster}
                        onChange={(orderSections) => setForm((f) => ({ ...f, orderSections }))}
                      />
                      {changes?.orderSections && role.permissions.qr_orders && (
                        <Changed
                          role={
                            role.orderSections.length > 0
                              ? sectionList(role.orderSections, sections)
                              : role.onRoster
                                ? "Their section that day"
                                : "Every section"
                          }
                          onUndo={() => setForm((f) => ({ ...f, orderSections: role.orderSections }))}
                        />
                      )}
                      {level === "EDIT" && (
                        <>
                          <Toggle
                            label="Can cancel orders"
                            hint={WORK.cancelsOrders}
                            checked={form.cancelsOrders}
                            onChange={(on) => set("cancelsOrders", on)}
                            testId="person-cancels-orders"
                          />
                          {note("cancelsOrders")}
                        </>
                      )}
                    </>
                  )}
                </Row>
              );
            })}
          </div>
        </section>
      ))}

      <Summary access={wanted} sections={sections} title={`What ${person.fullName} can do`} />

      <DialogFooter className="sticky -bottom-4 -mb-4 border-t bg-background py-3">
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
        <Button type="submit" size="lg" disabled={action.pending || !edited} data-testid="person-save">
          {action.pending && <Loader2 className="animate-spin" />} Save permissions
        </Button>
      </DialogFooter>
    </form>
  );
}

/** One permission; tinted while it differs from the role. */
function Row({ changed, testId, children }: { changed: boolean; testId?: string; children: React.ReactNode }) {
  return (
    <div className={cn("grid gap-2.5 p-3 first:rounded-t-xl last:rounded-b-xl", changed && "bg-amber-50")} data-testid={testId}>
      {children}
    </div>
  );
}

/** What the role gives instead, and the way back to it. */
function Changed({ role, onUndo }: { role: string; onUndo: () => void }) {
  return (
    <p className="flex flex-wrap items-center gap-x-2 text-xs text-amber-900">
      <span>
        <span className="font-semibold">Changed.</span> Role: {role}
      </span>
      <button type="button" onClick={onUndo} className="min-h-7 cursor-pointer font-medium text-primary underline-offset-2 hover:underline">
        Use role
      </button>
    </p>
  );
}
