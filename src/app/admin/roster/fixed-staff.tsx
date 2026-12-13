"use client";

import { type RefObject, useMemo, useRef, useState, useTransition } from "react";
import { ChefHat, Loader2, Pencil, Search } from "lucide-react";
import { toast } from "sonner";
import { cn } from "cn";
import { setSectionStaff } from "@/actions/section-staff";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import type { StaffMember } from "@/lib/allocation";
import { clearDraft, loadDraft, saveDraft, useHasDraft } from "@/lib/drafts";

/** A section the admin staffs for every day (the Kitchen): its id, name and people. */
export type FixedTeamView = { id: string; name: string; members: string[] };

const draftKey = (sectionId: string) => `section-staff:${sectionId}`;
/** The saved list a draft was ticked from: a draft made from another list is dropped. */
const draftBase = (members: string[]) => [...members].sort().join(",");

/**
 * The Kitchen's every-day staff, set by the admin alone and kept until changed:
 * shown above the daily roster with an editor (tick who works there).
 */
export function FixedStaffCard({ team, staff }: { team: FixedTeamView; staff: StaffMember[] }) {
  const [open, setOpen] = useState(false);
  // Focus the list when the dialog opens, not the search box: no phone keyboard over the names.
  const list = useRef<HTMLUListElement>(null);
  const hasDraft = useHasDraft(draftKey(team.id), draftBase(team.members));
  const byId = new Map(staff.map((s) => [s.id, s]));
  const people = team.members.map((id) => byId.get(id)).filter((s): s is StaffMember => Boolean(s));

  return (
    <section className="space-y-2 rounded-2xl border bg-card p-3 sm:p-4" data-testid={`fixed-staff-${team.name.toLowerCase()}`}>
      <div className="flex flex-wrap items-center gap-2">
        <ChefHat className="size-5 text-primary" aria-hidden />
        <h2 className="mr-auto font-medium">
          {team.name} <span className="font-normal text-muted-foreground">· every day</span>
        </h2>
        <Button variant={hasDraft ? "default" : "outline"} onClick={() => setOpen(true)} data-testid="fixed-staff-edit">
          <Pencil /> {hasDraft ? "Continue editing (not saved)" : `Edit ${team.name} staff`}
        </Button>
      </div>
      {people.length > 0 ? (
        <ul className="flex flex-wrap gap-1.5" aria-label={`${team.name} staff`}>
          {people.map((p) => (
            <li key={p.id} className="inline-flex h-8 items-center gap-1.5 rounded-full border bg-muted/40 px-3 text-sm">
              {p.fullName}
              {p.role === "TL" && <span className="rounded bg-primary/20 px-1 text-[10px] font-bold text-primary">TL</span>}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-warning">No one is in the {team.name} yet, so nobody can count it. Add its staff.</p>
      )}
      <p className="text-xs text-muted-foreground">
        They count the {team.name} every day except their week off, until you change this list. TLs do not allocate the {team.name}. Set
        their shift and week offs below as usual.
      </p>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-md" initialFocus={list}>
          {open && <FixedStaffForm team={team} staff={staff} listRef={list} onClose={() => setOpen(false)} />}
        </DialogContent>
      </Dialog>
    </section>
  );
}

function FixedStaffForm({
  team,
  staff,
  listRef,
  onClose,
}: {
  team: FixedTeamView;
  staff: StaffMember[];
  listRef: RefObject<HTMLUListElement | null>;
  onClose: () => void;
}) {
  const key = draftKey(team.id);
  const base = draftBase(team.members);
  const [picked, setPicked] = useState<Set<string>>(() => new Set(loadDraft<string[]>(key, base) ?? team.members));
  const [query, setQuery] = useState("");
  const [pending, start] = useTransition();
  const saved = new Set(team.members);
  const changed = picked.size !== saved.size || [...picked].some((id) => !saved.has(id));

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return staff
      .filter((p) => !q || p.fullName.toLowerCase().includes(q) || p.code.includes(q))
      .sort((a, b) => Number(saved.has(b.id)) - Number(saved.has(a.id)) || a.fullName.localeCompare(b.fullName));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `saved` follows team.members
  }, [staff, query, team.members]);

  const toggle = (id: string) => {
    const next = new Set(picked);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setPicked(next);
    // Unsaved ticks stay on the device (reload, Back, closing the browser).
    saveDraft(key, [...next], base);
  };
  const cancel = () => {
    clearDraft(key);
    onClose();
  };
  const save = () =>
    start(async () => {
      const result = await setSectionStaff({ sectionId: team.id, userIds: [...picked] }).catch(() => null);
      if (!result) return void toast.error("Could not reach the server. Your ticks are kept; try again.");
      if (!result.ok) return void toast.error(result.error);
      clearDraft(key);
      const { added, removed } = result.data!;
      toast.success(
        added || removed
          ? `${team.name} staff saved: ${[added && `${added} added`, removed && `${removed} removed`].filter(Boolean).join(", ")}.`
          : `${team.name} staff unchanged.`,
      );
      onClose();
    });

  return (
    <>
      <DialogHeader>
        <DialogTitle>{team.name} staff · every day</DialogTitle>
        <DialogDescription>
          Tick who works in the {team.name}. The list is kept until you change it. People you add leave the Lobby / Gold teams from today;
          put anyone you take off back in a team on the roster.
        </DialogDescription>
      </DialogHeader>
      <div className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Find staff" className="h-9 pl-8" aria-label="Find staff" />
      </div>
      <ul ref={listRef} tabIndex={-1} className="-mx-1 max-h-[50dvh] overflow-y-auto px-1 outline-none" aria-label={`Who works in the ${team.name}`}>
        {shown.map((p) => {
          const on = picked.has(p.id);
          return (
            <li key={p.id}>
              <button
                type="button"
                role="checkbox"
                aria-checked={on}
                onClick={() => toggle(p.id)}
                disabled={pending}
                className={cn(
                  "flex min-h-11 w-full items-center gap-3 rounded-lg px-2 text-left text-sm hover:bg-muted",
                  on && "font-medium text-foreground",
                )}
              >
                <span
                  className={cn(
                    "flex size-5 shrink-0 items-center justify-center rounded border text-[11px] font-bold",
                    on ? "border-primary bg-primary text-primary-foreground" : "border-input",
                  )}
                  aria-hidden
                >
                  {on && "✓"}
                </span>
                <span className="min-w-0 flex-1 truncate">{p.fullName}</span>
                {p.role === "TL" && <span className="rounded bg-primary/20 px-1 text-[10px] font-bold text-primary">TL</span>}
                <span className="font-mono text-xs text-muted-foreground">{p.code}</span>
              </button>
            </li>
          );
        })}
        {shown.length === 0 && <li className="p-4 text-center text-sm text-muted-foreground">No one found.</li>}
      </ul>
      <DialogFooter>
        <Button variant="outline" onClick={cancel} disabled={pending}>
          Cancel
        </Button>
        <Button onClick={save} disabled={pending || !changed} data-testid="fixed-staff-save">
          {pending && <Loader2 className="animate-spin" />} Save · {picked.size} {picked.size === 1 ? "person" : "people"}
        </Button>
      </DialogFooter>
    </>
  );
}
