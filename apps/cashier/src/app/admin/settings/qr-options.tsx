"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { type QrOptionsInput, saveQrOptions } from "@/actions/qr-orders";
import { usePermit } from "@/components/permit";
import { useAction } from "@/hooks/use-action";
import { clearDraft, loadDraft, saveDraft, useHasDraft } from "@/lib/drafts";
import { WORKFLOW_LABEL, WORKFLOWS } from "@kg/qr/routing";
import { DELIVERIES, DELIVERY_LABEL } from "@kg/qr/seats";
import type { QrSetting } from "@kg/qr/settings";
import { Badge } from "@kg/ui/badge";
import { Button } from "@kg/ui/button";
import { Field } from "@kg/ui/field";
import { Input } from "@kg/ui/input";
import { Switch } from "@kg/ui/switch";
import { SettingGroup, SettingNote, SettingRow } from "./setting-layout";

export const QR_OPTIONS_DRAFT = "settings:qr";

/** The options as typed: the windows stay text until they are saved. */
type Form = Omit<QrOptionsInput, "windows"> & { windows: Record<keyof QrOptionsInput["windows"], string> };

const formOf = (s: QrSetting): Form => ({
  guestsCanOrder: s.guestsCanOrder,
  useShows: s.useShows,
  workflow: s.workflow,
  deliveries: s.deliveries,
  counterPayments: s.counterPayments,
  windows: { opensMin: String(s.windows.opensMin), closesMin: String(s.windows.closesMin), intervalCutoffMin: String(s.windows.intervalCutoffMin) },
});

/** The saved options an unsaved change was made to: the change is dropped once they differ. */
export const qrOptionsBase = (s: QrSetting) => JSON.stringify(formOf(s));

const minutes = (v: string) => (/^\d{1,3}$/.test(v.trim()) ? Number(v) : -1);

/** Admin → Settings → QR ordering, once it is on: whether guests can order, how they get it, who makes it, and show times. */
export function QrOptionsForm({ setting }: { setting: QrSetting }) {
  const router = useRouter();
  const action = useAction(saveQrOptions);
  const { canEdit } = usePermit();
  const base = qrOptionsBase(setting);
  const hasDraft = useHasDraft(canEdit ? QR_OPTIONS_DRAFT : null, base);
  const [edits, setEdits] = useState<{ base: string; form: Form } | null>(null);
  const form = (edits?.base === base ? edits.form : null) ?? (hasDraft ? loadDraft<Form>(QR_OPTIONS_DRAFT, base) : null) ?? formOf(setting);
  const changed = JSON.stringify(form) !== base;
  const e = action.fieldErrors;

  function set(change: Partial<Form>) {
    const next = { ...form, ...change };
    setEdits({ base, form: next });
    if (JSON.stringify(next) === base) clearDraft(QR_OPTIONS_DRAFT);
    else saveDraft(QR_OPTIONS_DRAFT, next, base);
  }
  const setWindow = (key: keyof Form["windows"], value: string) => set({ windows: { ...form.windows, [key]: value } });

  return (
    <form
      className="space-y-8"
      data-testid="qr-options"
      onSubmit={async (ev) => {
        ev.preventDefault();
        // Input restored from the device stays on screen until the saved options arrive.
        setEdits({ base, form });
        const w = form.windows;
        if (!(await action.run({ ...form, windows: { opensMin: minutes(w.opensMin), closesMin: minutes(w.closesMin), intervalCutoffMin: minutes(w.intervalCutoffMin) } }))) return;
        clearDraft(QR_OPTIONS_DRAFT);
        router.refresh();
      }}
    >
      <SettingGroup title="Guests" description="Whether guests can order, how they get it and how they pay.">
        <SettingRow
          label
          title="Guests can order"
          description={
            form.guestsCanOrder
              ? form.useShows
                ? "Screen QR codes take orders around each show"
                : "Anyone who scans a screen's QR code can order, at any time"
              : "Scanning a screen's QR code shows that ordering isn't open"
          }
          control={<Switch checked={form.guestsCanOrder} disabled={!canEdit} aria-label="Guests can order" data-testid="qr-guests-can-order" onCheckedChange={(on) => set({ guestsCanOrder: on })} />}
        />
        <fieldset className="grid gap-1 p-4 text-sm sm:px-5">
          <legend className="float-left mb-1 font-medium">How guests get their order</legend>
          <div className="clear-both flex flex-wrap gap-x-6 gap-y-1">
            {DELIVERIES.filter((d) => form.useShows || d !== "interval").map((d) => (
              <label key={d} className="flex min-h-8 cursor-pointer items-center gap-2 has-[:disabled]:cursor-default">
                <input
                  type="checkbox"
                  className="size-4 accent-primary"
                  disabled={!canEdit}
                  checked={form.deliveries.includes(d)}
                  // In the list's own order, so ticking a box again is no change.
                  onChange={(ev) => set({ deliveries: DELIVERIES.filter((x) => (x === d ? ev.target.checked : form.deliveries.includes(x))) })}
                  data-testid={`qr-delivery-${d}`}
                />
                {DELIVERY_LABEL[d]}
              </label>
            ))}
          </div>
          {e.deliveries && <p className="text-xs text-destructive">{e.deliveries}</p>}
        </fieldset>
        <SettingRow
          label
          title="Pay at the counter"
          description={form.counterPayments ? "Guests can pay at the counter or to the staff member who brings the order" : "Guests must pay online"}
          meta={e.counterPayments && <span className="block text-xs text-destructive">{e.counterPayments}</span>}
          control={<Switch checked={form.counterPayments} disabled={!canEdit} aria-label="Pay at the counter" data-testid="qr-counter-payments" onCheckedChange={(on) => set({ counterPayments: on })} />}
        />
        <SettingRow title="Pay online" description="A super admin sets this up in Payments" control={<Badge variant={setting.onlinePayments ? "default" : "secondary"}>{setting.onlinePayments ? "On" : "Off"}</Badge>} />
      </SettingGroup>

      <SettingGroup title="Orders from several sections" description="What happens when an order has items made in different sections." testId="qr-workflow">
        <div role="radiogroup" aria-label="Orders from several sections" className="divide-y">
          {WORKFLOWS.map((w) => (
            <label key={w} className="flex cursor-pointer items-start gap-3 p-4 text-sm has-checked:bg-primary/5 has-[:disabled]:cursor-default sm:px-5">
              <input type="radio" name="qr-workflow" className="mt-0.5 size-4 shrink-0 accent-primary" disabled={!canEdit} checked={form.workflow === w} onChange={() => set({ workflow: w })} data-testid={`qr-workflow-${w}`} />
              <span>
                <span className="block font-medium">{WORKFLOW_LABEL[w].title}</span>
                <span className="mt-0.5 block text-muted-foreground">{WORKFLOW_LABEL[w].text}</span>
              </span>
            </label>
          ))}
        </div>
        <SettingNote>A change applies to new orders. Orders already placed go on as they were.</SettingNote>
      </SettingGroup>

      <SettingGroup title="Show times" description="Optional. Limits ordering to the time around each show.">
        <SettingRow
          label
          title="Use show times"
          description={form.useShows ? "Guests order for a show. Type each day's shows in Admin → Screens" : "No shows to type in: guests can order at any time"}
          control={<Switch checked={form.useShows} disabled={!canEdit} aria-label="Use show times" data-testid="qr-use-shows" onCheckedChange={(on) => set({ useShows: on })} />}
        />
        {form.useShows && (
          <div className="grid items-start gap-4 p-4 sm:grid-cols-3 sm:px-5">
            <Field label="Ordering opens" hint="Minutes before the start" error={e["windows.opensMin"]}>
              <Input value={form.windows.opensMin} inputMode="numeric" disabled={!canEdit} onChange={(ev) => setWindow("opensMin", ev.target.value)} />
            </Field>
            <Field label="Ordering closes" hint="Minutes before the end" error={e["windows.closesMin"]}>
              <Input value={form.windows.closesMin} inputMode="numeric" disabled={!canEdit} onChange={(ev) => setWindow("closesMin", ev.target.value)} />
            </Field>
            <Field label="Interval orders close" hint="Minutes before the interval" error={e["windows.intervalCutoffMin"]}>
              <Input value={form.windows.intervalCutoffMin} inputMode="numeric" disabled={!canEdit} onChange={(ev) => setWindow("intervalCutoffMin", ev.target.value)} />
            </Field>
          </div>
        )}
      </SettingGroup>

      {canEdit && changed && (
        <div className="sticky bottom-4 z-20 flex items-center gap-2 rounded-2xl border bg-card p-3 shadow-lg sm:pl-5" data-testid="qr-options-unsaved">
          <p className="mr-auto text-sm font-medium">Unsaved changes</p>
          <Button
            type="button"
            variant="outline"
            size="lg"
            disabled={action.pending}
            onClick={() => {
              setEdits(null);
              clearDraft(QR_OPTIONS_DRAFT);
            }}
          >
            Discard
          </Button>
          <Button type="submit" size="lg" disabled={action.pending} data-testid="qr-options-save">
            {action.pending && <Loader2 className="animate-spin" />} Save
          </Button>
        </div>
      )}
    </form>
  );
}
