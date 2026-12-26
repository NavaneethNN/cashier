"use client";

import { useEffect, useState } from "react";
import { Loader2, PencilLine, Save, X } from "lucide-react";
import { cn } from "cn";
import { correctStockEntry } from "@/actions/admin-stock";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { Field } from "@/components/field";
import { usePermit } from "@/components/permit";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { LiveStatus } from "@/components/live-status";
import { useAction } from "@/hooks/use-action";
import { useLiveVersion } from "@/hooks/use-live-version";
import { clearDraft, loadDraft, saveDraft, useHasDraft } from "@/lib/drafts";
import type { StockEntryStatus } from "@/db/schema";
import { REASON_MAX, STAFF_NAME_MAX } from "@/lib/constants";
import { formatQuantity, parseAdjustment, parseQuantity, reductionOf, stockReduction } from "@/lib/quantity";

type Item = {
  id: string;
  productName: string;
  unit: string;
  /** null when the opening was not counted (it is optional). */
  opening: number | null;
  adjustment: number;
  closing: number | null;
  openingCountedBy?: string | null;
  closingCountedBy?: string | null;
};

const By = ({ name }: { name?: string | null }) =>
  name ? <span className="block text-xs font-normal text-muted-foreground">by {name}</span> : null;
type EntryView = {
  id: string;
  status: StockEntryStatus;
  version: string;
  openingStaffName: string;
  closingStaffName: string;
  items: Item[];
};
type Draft = { opening: string; adjustment: string; closing: string };

const toText = (n: number | null) => (n === null ? "" : String(n));

/** The entries of `from` whose keys are in `allowed`. */
function pick<V>(from: Record<string, V>, allowed: Record<string, unknown>): Record<string, V> {
  return Object.fromEntries(Object.entries(from).filter(([k]) => k in allowed));
}

/** Unsaved correction of one entry, kept on this device for the version it was made on. */
type Correction = {
  drafts: Record<string, Draft>;
  openingStaffName: string;
  closingStaffName: string;
  reason: string;
};
const draftKeyOf = (entry: EntryView) => `correct-entry:${entry.id}`;

/** `live`: the version of what the page shows (src/lib/data/live-version.ts), for the live updates. */
export function EntryEditor({ entry, live: version }: { entry: EntryView; live: string }) {
  // An unsaved correction reopens after a reload, Back or a closed browser.
  const hasDraft = useHasDraft(draftKeyOf(entry), String(entry.version));
  const [editing, setEditing] = useState(false);
  const { canEdit } = usePermit();
  const open = canEdit && (editing || hasDraft);
  // The page updates by itself (a staff edit, a close or reopen) while the count is only looked at;
  // never under a correction being made, which instead says when the count has changed.
  const live = useLiveVersion({ url: `/api/admin/closing/counts/live?entry=${entry.id}`, version, hold: open });
  return open ? (
    <Editor
      entry={entry}
      changed={live.behind}
      onDone={() => {
        clearDraft(draftKeyOf(entry));
        setEditing(false);
      }}
    />
  ) : (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <h2 className="text-lg font-semibold">Products</h2>
          <LiveStatus live={live} />
        </div>
        {canEdit && (
          <Button variant="outline" size="lg" onClick={() => setEditing(true)}>
            <PencilLine /> {entry.status === "COMPLETED" ? "Correct count" : "Correct / complete count"}
          </Button>
        )}
      </div>
      <div className="overflow-x-auto rounded-2xl border bg-card">
        <table className="w-full min-w-[640px] text-sm">
          <thead className="text-xs text-muted-foreground">
            <tr className="border-b">
              <th className="px-4 py-2.5 text-left font-medium">#</th>
              <th className="px-4 py-2.5 text-left font-medium">Product</th>
              <th className="px-4 py-2.5 text-right font-medium">Opening</th>
              <th className="px-4 py-2.5 text-right font-medium">Adjustment</th>
              <th className="px-4 py-2.5 text-right font-medium">Closing</th>
              <th className="px-4 py-2.5 text-right font-medium">Sale / Reduction</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {entry.items.map((item, i) => (
              <tr key={item.id}>
                <td className="px-4 py-2.5 text-muted-foreground tabular-nums">{i + 1}</td>
                <td className="px-4 py-2.5">
                  <span className="font-medium">{item.productName}</span>{" "}
                  {item.unit && <span className="text-xs text-muted-foreground">({item.unit})</span>}
                </td>
                <td className="px-4 py-2.5 text-right tabular-nums">
                  {formatQuantity(item.opening)}
                  <By name={item.openingCountedBy} />
                </td>
                <td className="px-4 py-2.5 text-right tabular-nums text-muted-foreground">
                  {item.adjustment === 0 ? "—" : `${item.adjustment > 0 ? "+" : ""}${formatQuantity(item.adjustment)}`}
                </td>
                <td className="px-4 py-2.5 text-right font-medium tabular-nums">
                  {item.closing === null ? <span className="text-warning">Pending</span> : formatQuantity(item.closing)}
                  {item.closing !== null && <By name={item.closingCountedBy} />}
                </td>
                <td className="px-4 py-2.5 text-right font-semibold tabular-nums text-primary">
                  {formatQuantity(reductionOf(item.opening, item.closing, item.adjustment))}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-muted-foreground">Sale = opening + adjustment − closing</p>
    </div>
  );
}

function initialCorrection(entry: EntryView): Correction {
  return {
    drafts: Object.fromEntries(
      entry.items.map((i) => [i.id, { opening: toText(i.opening), adjustment: toText(i.adjustment), closing: toText(i.closing) }]),
    ),
    openingStaffName: entry.openingStaffName,
    closingStaffName: entry.closingStaffName,
    reason: "",
  };
}

/** `changed`: the count changed after the correction was opened (it can no longer be saved). */
function Editor({ entry, changed, onDone }: { entry: EntryView; changed: boolean; onDone: () => void }) {
  const key = draftKeyOf(entry);
  // The version the correction was made on: saved against it, so the server refuses it if the count
  // changed meanwhile (whatever refreshed the page) instead of writing these figures over the change.
  const [version] = useState(entry.version);
  const base = String(version);
  const [start] = useState(() => {
    const initial = initialCorrection(entry);
    const saved = loadDraft<Correction>(key, base);
    // Only items that still exist; anything missing falls back to the stored figures.
    return saved ? { ...initial, ...saved, drafts: { ...initial.drafts, ...pick(saved.drafts, initial.drafts) } } : initial;
  });
  const [initialJson] = useState(() => JSON.stringify(initialCorrection(entry)));
  const [drafts, setDrafts] = useState<Record<string, Draft>>(start.drafts);
  const [openingStaffName, setOpeningName] = useState(start.openingStaffName);
  const [closingStaffName, setClosingName] = useState(start.closingStaffName);
  const [reason, setReason] = useState(start.reason);

  useEffect(() => {
    const now: Correction = { drafts, openingStaffName, closingStaffName, reason };
    if (JSON.stringify(now) === initialJson) clearDraft(key);
    else saveDraft(key, now, base);
  }, [key, base, initialJson, drafts, openingStaffName, closingStaffName, reason]);
  const [confirming, setConfirming] = useState(false);
  const action = useAction(correctStockEntry);
  const errors = action.fieldErrors;
  const completing = entry.status === "OPENING_COMPLETED";

  const set = (id: string, field: keyof Draft, value: string) =>
    setDrafts((d) => ({ ...d, [id]: { ...d[id], [field]: value } }));

  async function save() {
    const ok = await action.run({
      entryId: entry.id,
      version,
      openingStaffName,
      closingStaffName,
      reason,
      items: entry.items.map((i) => ({ itemId: i.id, ...drafts[i.id] })),
    });
    setConfirming(false);
    if (ok) onDone();
  }

  const numberInput = (id: string, field: keyof Draft, label: string) => (
    <Input
      type="number"
      inputMode="decimal"
      step="any"
      value={drafts[id][field]}
      onChange={(e) => set(id, field, e.target.value)}
      onWheel={(e) => e.currentTarget.blur()}
      aria-label={label}
      aria-invalid={Boolean(errors[`${id}.${field}`])}
      title={errors[`${id}.${field}`]}
      className="h-9 w-24 text-right tabular-nums"
      placeholder={field === "closing" ? "—" : "0"}
    />
  );

  return (
    <section className="space-y-4 rounded-2xl border border-primary/30 bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-semibold">Correct stock count</h2>
        </div>
        <Button variant="ghost" size="lg" onClick={onDone} disabled={action.pending}>
          <X /> Cancel
        </Button>
      </div>

      {/* Not during a save: the save itself changes the count before the page shows it. */}
      {changed && !action.pending && (
        <p className="rounded-lg border border-warning/30 bg-warning/10 p-3 text-sm text-warning" role="alert" data-testid="entry-changed">
          This count changed after you opened the correction. Cancel to see the new figures, then correct again.
        </p>
      )}
      {errors.form && <p className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive">{errors.form}</p>}

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Opening counted by" error={errors.openingStaffName} hint="Optional">
          <Input value={openingStaffName} onChange={(e) => setOpeningName(e.target.value)} maxLength={STAFF_NAME_MAX} className="h-10" />
        </Field>
        <Field label="Closing counted by" error={errors.closingStaffName} hint={completing ? "Required" : undefined}>
          <Input value={closingStaffName} onChange={(e) => setClosingName(e.target.value)} maxLength={STAFF_NAME_MAX} className="h-10" />
        </Field>
      </div>

      <div className="overflow-x-auto rounded-xl border">
        <table className="w-full min-w-[720px] text-sm">
          <thead className="text-xs text-muted-foreground">
            <tr className="border-b">
              <th className="px-3 py-2 text-left font-medium">Product</th>
              <th className="px-3 py-2 text-right font-medium">Opening</th>
              <th className="px-3 py-2 text-right font-medium">Adjustment (±)</th>
              <th className="px-3 py-2 text-right font-medium">Closing</th>
              <th className="px-3 py-2 text-right font-medium">Reduction</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {entry.items.map((item) => {
              const d = drafts[item.id];
              const o = parseQuantity(d.opening);
              const a = parseAdjustment(d.adjustment === "" ? "0" : d.adjustment);
              const c = parseQuantity(d.closing);
              const reduction = o.ok && a.ok && c.ok ? stockReduction(o.value, c.value, a.value) : null;
              const rowError = errors[`${item.id}.opening`] ?? errors[`${item.id}.adjustment`] ?? errors[`${item.id}.closing`];
              return (
                <tr key={item.id} className={cn(rowError && "bg-destructive/5")}>
                  <td className="px-3 py-2">
                    <span className="font-medium">{item.productName}</span>{" "}
                    {item.unit && <span className="text-xs text-muted-foreground">({item.unit})</span>}
                    {rowError && <span className="block text-xs text-destructive">{rowError}</span>}
                  </td>
                  <td className="px-3 py-2">
                    <div className="flex justify-end">{numberInput(item.id, "opening", `Opening for ${item.productName}`)}</div>
                  </td>
                  <td className="px-3 py-2">
                    <div className="flex justify-end">{numberInput(item.id, "adjustment", `Adjustment for ${item.productName}`)}</div>
                  </td>
                  <td className="px-3 py-2">
                    <div className="flex justify-end">{numberInput(item.id, "closing", `Closing for ${item.productName}`)}</div>
                  </td>
                  <td className={cn("px-3 py-2 text-right font-semibold tabular-nums", reduction !== null && reduction < 0 ? "text-destructive" : "text-primary")}>
                    {reduction === null ? "—" : formatQuantity(reduction)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <Field label="Reason for correction" error={errors.reason} hint="Required. Saved in the audit log.">
        <Textarea value={reason} onChange={(e) => setReason(e.target.value)} maxLength={REASON_MAX} placeholder="e.g. Recount after delivery of 24 bottles" />
      </Field>

      <div className="flex justify-end">
        <Button size="lg" disabled={action.pending || !reason.trim() || changed} onClick={() => setConfirming(true)}>
          <Save /> Save correction
        </Button>
      </div>

      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title="Save this correction?"
        description="Recorded in the audit log with your reason."
        confirmLabel="Save correction"
        pending={action.pending}
        onConfirm={save}
      >
        {action.pending && <Loader2 className="mx-auto animate-spin" />}
      </ConfirmDialog>
    </section>
  );
}
