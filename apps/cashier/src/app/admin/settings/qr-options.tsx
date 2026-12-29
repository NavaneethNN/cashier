"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { type QrOptionsInput, saveQrOptions } from "@/actions/qr-orders";
import { usePermit } from "@/components/permit";
import { useAction } from "@/hooks/use-action";
import { clearDraft, loadDraft, saveDraft, useHasDraft } from "@/lib/drafts";
import { cleanHandledBy, cleanSectionIds, WORKFLOW_LABEL, WORKFLOWS } from "@kg/qr/routing";
import { DELIVERIES, DELIVERY_LABEL } from "@kg/qr/seats";
import type { SectionOption } from "@kg/qr/section-people";
import type { QrSetting } from "@kg/qr/settings";
import { Badge } from "@kg/ui/badge";
import { Button } from "@kg/ui/button";
import { Field } from "@kg/ui/field";
import { Input } from "@kg/ui/input";
import { NativeSelect } from "@kg/ui/native-select";
import { Switch } from "@kg/ui/switch";
import { SettingGroup, SettingNote, SettingRow } from "./setting-layout";

export const QR_OPTIONS_DRAFT = "settings:qr";
/** The choice for a section that takes no QR orders (`noDeliveries`). */
const NO_DELIVERIES = "none";

/** The options as typed: the windows stay text until they are saved. */
type Form = Omit<QrOptionsInput, "windows"> & { windows: Record<keyof QrOptionsInput["windows"], string> };

const formOf = (s: QrSetting): Form => ({
  guestsCanOrder: s.guestsCanOrder,
  useShows: s.useShows,
  workflow: s.workflow,
  handledBy: s.handledBy,
  noDeliveries: s.noDeliveries,
  pickupStep: s.pickupStep,
  hideGuest: s.hideGuest,
  deliveries: s.deliveries,
  windows: { opensMin: String(s.windows.opensMin), closesMin: String(s.windows.closesMin), intervalCutoffMin: String(s.windows.intervalCutoffMin) },
});

/** The saved options an unsaved change was made to: the change is dropped once they differ. */
export const qrOptionsBase = (s: QrSetting) => JSON.stringify(formOf(s));

const minutes = (v: string) => (/^\d{1,3}$/.test(v.trim()) ? Number(v) : -1);

/** Admin → Settings → QR ordering, once it is on: whether guests can order, how they get it, who makes it, and show times. */
export function QrOptionsForm({ setting, sections }: { setting: QrSetting; sections: SectionOption[] }) {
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

  /** Who takes a section's orders: itself (""), another section, or nobody. */
  function setHandler(id: string, to: string) {
    const none = to === NO_DELIVERIES;
    const others = form.noDeliveries.filter((x) => x !== id);
    set({ handledBy: cleanHandledBy({ ...form.handledBy, [id]: none ? "" : to }), noDeliveries: cleanSectionIds(none ? [...others, id] : others) });
  }

  return (
    <form
      className="space-y-8"
      data-testid="qr-options"
      onSubmit={async (ev) => {
        ev.preventDefault();
        // Input restored from the device stays on screen until the saved options arrive.
        setEdits({ base, form });
        const w = form.windows;
        if (
          !(await action.run({
            ...form,
            windows: { opensMin: minutes(w.opensMin), closesMin: minutes(w.closesMin), intervalCutoffMin: minutes(w.intervalCutoffMin) },
          }))
        )
          return;
        clearDraft(QR_OPTIONS_DRAFT);
        router.refresh();
      }}
    >
      <SettingGroup title="Guests" description="Whether guests can order and how they get it.">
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
          meta={e.guestsCanOrder && <span className="block text-xs text-destructive">{e.guestsCanOrder}</span>}
          control={
            <Switch
              checked={form.guestsCanOrder}
              disabled={!canEdit}
              aria-label="Guests can order"
              data-testid="qr-guests-can-order"
              onCheckedChange={(on) => set({ guestsCanOrder: on })}
            />
          }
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
          title="Pay online"
          description={
            setting.onlinePayments
              ? "Guests pay with UPI or card; the order is placed once it is paid"
              : "Guests can't order until a super admin turns this on in Payments. It is the only way to pay"
          }
          control={<Badge variant={setting.onlinePayments ? "default" : "secondary"}>{setting.onlinePayments ? "On" : "Off"}</Badge>}
        />
      </SettingGroup>

      <SettingGroup title="Orders from several sections" description="What happens when an order has items made in different sections." testId="qr-workflow">
        <div role="radiogroup" aria-label="Orders from several sections" className="divide-y">
          {WORKFLOWS.map((w) => (
            <label key={w} className="flex cursor-pointer items-start gap-3 p-4 text-sm has-checked:bg-primary/5 has-[:disabled]:cursor-default sm:px-5">
              <input
                type="radio"
                name="qr-workflow"
                className="mt-0.5 size-4 shrink-0 accent-primary"
                disabled={!canEdit}
                checked={form.workflow === w}
                onChange={() => set({ workflow: w })}
                data-testid={`qr-workflow-${w}`}
              />
              <span>
                <span className="block font-medium">{WORKFLOW_LABEL[w].title}</span>
                <span className="mt-0.5 block text-muted-foreground">{WORKFLOW_LABEL[w].text}</span>
              </span>
            </label>
          ))}
        </div>
        {form.workflow === "parts" && (
          <>
            <SettingRow
              label
              title="Confirm the pick-up"
              description={
                form.pickupStep
                  ? "The serving section taps Order ready after picking up the other section's items, then Delivered"
                  : "Once the other section is ready, the serving section taps Delivered straight away"
              }
              control={
                <Switch
                  checked={form.pickupStep}
                  disabled={!canEdit}
                  aria-label="Confirm the pick-up"
                  data-testid="qr-pickup-step"
                  onCheckedChange={(on) => set({ pickupStep: on })}
                />
              }
            />
            <SettingRow
              label
              title="Hide the guest from the other section"
              description={
                form.hideGuest
                  ? "It sees its items marked From Ground Floor (the serving section), without the guest's name, seat or payment"
                  : "It also sees the guest's name and seat"
              }
              control={
                <Switch
                  checked={form.hideGuest}
                  disabled={!canEdit}
                  aria-label="Hide the guest from the other section"
                  data-testid="qr-hide-guest"
                  onCheckedChange={(on) => set({ hideGuest: on })}
                />
              }
            />
          </>
        )}
        <SettingNote>A change of who delivers applies to new orders. Orders already placed go on as they were.</SettingNote>
      </SettingGroup>

      <SettingGroup
        title="Who takes each section's orders"
        description="A section inside another one can work through it: with the Kitchen set to Lobby, kitchen items go to the Lobby's Orders screen. One that never handles QR orders, like the Box Office, is set to No deliveries."
        testId="qr-handled-by"
      >
        {sections.map((s) => (
          <SettingRow
            key={s.id}
            title={s.name}
            control={
              <NativeSelect
                aria-label={`Who takes orders for ${s.name}`}
                className="w-48"
                value={form.noDeliveries.includes(s.id) ? NO_DELIVERIES : (form.handledBy[s.id] ?? "")}
                // One that already takes another section's orders keeps its own screen.
                disabled={!canEdit || Object.values(form.handledBy).includes(s.id)}
                onChange={(ev) => setHandler(s.id, ev.target.value)}
                data-testid={`qr-handled-${s.name}`}
              >
                <option value="">Its own screen</option>
                {sections
                  .filter((x) => x.id !== s.id && !form.handledBy[x.id] && !form.noDeliveries.includes(x.id))
                  .map((x) => (
                    <option key={x.id} value={x.id}>
                      Through {x.name}
                    </option>
                  ))}
                <option value={NO_DELIVERIES}>No deliveries</option>
              </NativeSelect>
            }
          />
        ))}
        <SettingNote>Applies to new orders. Finish open ones first.</SettingNote>
      </SettingGroup>

      <SettingGroup title="Show times" description="Optional. Limits ordering to the time around each show.">
        <SettingRow
          label
          title="Use show times"
          description={
            form.useShows ? "Guests order for a show. Type each day's shows in Admin → Screens" : "No shows to type in: guests can order at any time"
          }
          control={
            <Switch
              checked={form.useShows}
              disabled={!canEdit}
              aria-label="Use show times"
              data-testid="qr-use-shows"
              onCheckedChange={(on) => set({ useShows: on })}
            />
          }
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
              <Input
                value={form.windows.intervalCutoffMin}
                inputMode="numeric"
                disabled={!canEdit}
                onChange={(ev) => setWindow("intervalCutoffMin", ev.target.value)}
              />
            </Field>
          </div>
        )}
      </SettingGroup>

      {canEdit && changed && (
        <div
          className="sticky bottom-[calc(var(--work-bar)+1rem)] z-20 flex items-center gap-2 rounded-2xl border bg-card p-3 shadow-lg sm:pl-5"
          data-testid="qr-options-unsaved"
        >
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
