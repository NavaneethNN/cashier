"use client";

import { useState } from "react";
import { ArrowDown, CopyPlus, Gift, Pencil, Plus, Repeat2, Sparkles, Trash2, TriangleAlert } from "lucide-react";
import { cn } from "cn";
import { deleteUpsell, saveUpsell, setSpendTarget, setUpsellActive, type UpsellInput } from "@/actions/upsell";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { EditOnly, usePermit } from "@/components/permit";
import { useAction } from "@/hooks/use-action";
import { discardFormDraft, useFormDraft, useReopenDraft } from "@/hooks/use-form-draft";
import type { QrCategory, QrMenuItem } from "@/lib/data/qr";
import type { UpsellRule } from "@/lib/data/upsell";
import { Badge } from "@kg/ui/badge";
import { Button } from "@kg/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@kg/ui/dialog";
import { Field } from "@kg/ui/field";
import { Input } from "@kg/ui/input";
import { NativeSelect } from "@kg/ui/native-select";
import { Switch } from "@kg/ui/switch";
import { formatRupeesShort } from "@kg/core/cash";
import { HEADLINE_MAX, type UpsellAction, type UpsellStrategy, UPSELL_STRATEGIES, upsellExtra, upsellHeadline } from "@kg/qr/upsell";

const RULE_DRAFT = "qr-upsell";

/** A side of a rule, as the office reads it: the item and size names, its price, and why guests won't see it, if they won't. */
type Side = { name: string; size: string | null; pricePaise: number | null; problem: string | null };

function sideOf(items: QrMenuItem[], itemId: string, sizeId: string | null): Side {
  const item = items.find((i) => i.id === itemId);
  if (!item) return { name: "An item no longer on the menu", size: null, pricePaise: null, problem: "removed from the menu" };
  const size = sizeId ? item.sizes.find((z) => z.id === sizeId) : null;
  const problem = !item.isActive ? `${item.name} is archived` : sizeId && !size ? `that size of ${item.name} was taken off` : null;
  return {
    name: item.name,
    size: sizeId ? (size?.name ?? "old size") : null,
    pricePaise: size ? size.pricePaise : sizeId ? null : item.sizes.length ? null : item.pricePaise,
    problem,
  };
}

const ACTIONS: { key: UpsellAction; label: string; text: string; icon: typeof Repeat2 }[] = [
  { key: "replace", label: "Replace", text: "Swaps it into the cart in place of what they added, same quantity.", icon: Repeat2 },
  { key: "add", label: "Add", text: "Adds one next to what they added.", icon: CopyPlus },
];

/**
 * Admin → Upsell: one block per strategy (UPSELL_STRATEGIES), each with its rules. The first strategy is
 * the premium suggestion: when a guest adds an item, the item picked here shows under it.
 */
type SpendTargetView = { on: boolean; examples: { cartPaise: number; targetPaise: number; rewardPaise: number }[] };

export function UpsellManager({
  categories,
  items,
  rules,
  spendTarget,
}: {
  categories: QrCategory[];
  items: QrMenuItem[];
  rules: UpsellRule[];
  spendTarget: SpendTargetView;
}) {
  const { canEdit } = usePermit();
  const [picked, setPicked] = useState<{ strategy: UpsellStrategy; rule: UpsellRule | null } | null>(null);
  const left = useReopenDraft(RULE_DRAFT);
  const reopened =
    !canEdit || left === null
      ? null
      : left === "new"
        ? { strategy: "upgrade" as const, rule: null }
        : (() => {
            const rule = rules.find((r) => r.id === left);
            return rule ? { strategy: rule.strategy, rule } : null;
          })();
  const editing = picked ?? reopened;
  const onMenu = items.filter((i) => i.isActive);
  const close = () => {
    discardFormDraft(RULE_DRAFT);
    setPicked(null);
  };

  return (
    <div className="space-y-8">
      {UPSELL_STRATEGIES.map((s) => {
        const list = rules.filter((r) => r.strategy === s.key);
        const on = list.filter((r) => r.isActive).length;
        return (
          <section key={s.key} className="space-y-3" data-testid={`upsell-strategy-${s.key}`}>
            <div className="flex flex-wrap items-start gap-3">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                <Sparkles className="size-5" aria-hidden />
              </span>
              <div className="min-w-0 flex-1">
                <h2 className="flex flex-wrap items-center gap-2 font-semibold">
                  {s.label}
                  {list.length > 0 && (
                    <Badge variant="secondary" className="tabular-nums">
                      {on} of {list.length} on
                    </Badge>
                  )}
                </h2>
                <p className="text-sm text-muted-foreground">{s.hint}</p>
              </div>
              <EditOnly>
                <Button onClick={() => setPicked({ strategy: s.key, rule: null })} disabled={onMenu.length < 2} data-testid={`upsell-add-${s.key}`}>
                  <Plus /> Rule
                </Button>
              </EditOnly>
            </div>
            {list.length === 0 ? (
              <p className="rounded-2xl border border-dashed p-6 text-center text-sm text-muted-foreground">
                No rules yet. Add one, such as Peri Peri Fries → Paneer Loaded Fries, or Coke 450 ml → Coke 650 ml.
              </p>
            ) : (
              <ul className="grid gap-2 md:grid-cols-2">
                {list.map((r) => (
                  <RuleCard key={r.id} rule={r} items={items} onEdit={() => setPicked({ strategy: r.strategy, rule: r })} />
                ))}
              </ul>
            )}
          </section>
        );
      })}

      <SpendTargetCard view={spendTarget} />

      <p className="text-xs text-muted-foreground">
        Suggestions only show for items guests can order now: a sold-out or archived item is skipped by itself. Prices are always the menu&apos;s.
      </p>

      <Dialog open={editing !== null} onOpenChange={(o) => !o && close()}>
        <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-lg">
          {editing !== null && (
            <RuleForm
              key={editing.rule?.id ?? "new"}
              strategy={editing.strategy}
              rule={editing.rule}
              categories={categories}
              items={onMenu}
              onClose={() => setPicked(null)}
            />
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

/** The spend target: one switch. Each target is worked out from the menu's prices, so there is nothing to set. */
function SpendTargetCard({ view }: { view: SpendTargetView }) {
  const { canEdit } = usePermit();
  const turn = useAction(setSpendTarget);
  return (
    <section className="space-y-3" data-testid="upsell-strategy-spend-target">
      <div className="flex flex-wrap items-start gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
          <Gift className="size-5" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="flex flex-wrap items-center gap-2 font-semibold">
            Spend target
            <Badge variant={view.on ? "default" : "secondary"}>{view.on ? "On" : "Off"}</Badge>
          </h2>
          <p className="text-sm text-muted-foreground">
            When a guest opens their bill, they get one target a little above their total, and money off once their order reaches it. Worked out from your menu
            prices, just past what one item can close, so guests add a little more. Shown once per phone and seat for each show.
          </p>
        </div>
        <Switch
          checked={view.on}
          disabled={!canEdit || turn.pending}
          aria-label="Spend target on"
          onCheckedChange={(on) => turn.run({ on })}
          data-testid="spend-target-switch"
        />
      </div>
      {view.examples.length > 0 && (
        <div className="rounded-2xl border p-4">
          <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">With today&apos;s menu</p>
          <ul className="mt-2 grid gap-x-6 gap-y-1.5 text-sm sm:grid-cols-2" data-testid="spend-target-examples">
            {view.examples.map((e) => (
              <li key={e.cartPaise} className="flex justify-between gap-3 tabular-nums">
                <span className="text-muted-foreground">{formatRupeesShort(e.cartPaise)} cart</span>
                <span>
                  target <span className="font-semibold">{formatRupeesShort(e.targetPaise)}</span>, {formatRupeesShort(e.rewardPaise)} off
                </span>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-xs text-muted-foreground">Money off is a tenth of the target, up to ₹150. Sales reports show it.</p>
        </div>
      )}
    </section>
  );
}

function SideText({ side, label }: { side: Side; label: string }) {
  return (
    <div className="min-w-0">
      <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">{label}</p>
      <p className="truncate font-medium">
        {side.name}
        {side.size && <span className="text-muted-foreground"> · {side.size}</span>}
      </p>
      {side.pricePaise !== null && <p className="text-sm text-muted-foreground tabular-nums">{formatRupeesShort(side.pricePaise)}</p>}
    </div>
  );
}

function RuleCard({ rule: r, items, onEdit }: { rule: UpsellRule; items: QrMenuItem[]; onEdit: () => void }) {
  const active = useAction(setUpsellActive);
  const remove = useAction(deleteUpsell);
  const [asking, setAsking] = useState(false);
  const { canEdit } = usePermit();
  const from = sideOf(items, r.sourceItemId, r.sourceSizeId);
  const to = sideOf(items, r.targetItemId, r.targetSizeId);
  if (from.size === null && r.sourceSizeId === null && items.find((i) => i.id === r.sourceItemId)?.sizes.length) from.size = "any size";
  const target = items.find((i) => i.id === r.targetItemId);
  const problem = from.problem ?? to.problem ?? (target && !target.isAvailable ? `${target.name} is sold out, so it is skipped for now` : null);
  const extra = from.pricePaise !== null && to.pricePaise !== null ? upsellExtra(r.action, from.pricePaise, to.pricePaise) : null;
  const action = ACTIONS.find((a) => a.key === r.action)!;
  return (
    <li className={cn("rounded-2xl border bg-card p-3", !r.isActive && "opacity-70")} data-testid={`upsell-rule-${from.name}`}>
      <div className="grid gap-2">
        <SideText side={from} label="When a guest adds" />
        <div className="flex items-center gap-2 text-muted-foreground">
          <ArrowDown className="size-4" aria-hidden />
          <Badge variant={r.action === "replace" ? "default" : "secondary"} className="gap-1">
            <action.icon className="size-3" aria-hidden /> {action.label}
          </Badge>
          {extra !== null && extra > 0 && <span className="text-xs tabular-nums">guest pays {formatRupeesShort(extra)} more</span>}
        </div>
        <SideText side={to} label="Suggest" />
        <p className="text-sm text-muted-foreground">
          Headline: <span className="text-foreground">&ldquo;{upsellHeadline(r)}&rdquo;</span>
        </p>
        {problem && (
          <p className="flex items-start gap-1.5 text-sm text-amber-700 dark:text-amber-400">
            <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden /> Not shown to guests: {problem}.
          </p>
        )}
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2 border-t pt-2">
        <label className="mr-auto flex items-center gap-2 text-sm">
          <Switch
            checked={r.isActive}
            disabled={!canEdit || active.pending}
            aria-label={`Rule for ${from.name} on`}
            onCheckedChange={(on) => active.run({ id: r.id, active: on })}
            data-testid={`upsell-switch-${from.name}`}
          />
          {r.isActive ? "On" : "Paused"}
        </label>
        <EditOnly>
          <Button variant="ghost" size="sm" onClick={onEdit} data-testid={`upsell-edit-${from.name}`}>
            <Pencil /> Edit
          </Button>
          <Button variant="ghost" size="sm" onClick={() => setAsking(true)}>
            <Trash2 /> Delete
          </Button>
        </EditOnly>
      </div>
      <ConfirmDialog
        open={asking}
        onOpenChange={setAsking}
        title="Delete this rule?"
        description={`Guests adding ${from.name} won't be offered ${to.name} any more. To stop it for a while instead, switch it off.`}
        confirmLabel="Delete"
        destructive
        pending={remove.pending}
        onConfirm={async () => {
          if (await remove.run({ id: r.id })) setAsking(false);
        }}
      />
    </li>
  );
}

/** Items in the menu's order, under their categories. */
function ItemOptions({ categories, items }: { categories: QrCategory[]; items: QrMenuItem[] }) {
  return categories.map((c) => {
    const list = items.filter((i) => i.categoryId === c.id);
    if (list.length === 0) return null;
    return (
      <optgroup key={c.id} label={c.name}>
        {list.map((i) => (
          <option key={i.id} value={i.id}>
            {i.name}
            {i.sizes.length === 0 ? ` · ${formatRupeesShort(i.pricePaise)}` : ""}
            {i.isAvailable ? "" : " (sold out)"}
          </option>
        ))}
      </optgroup>
    );
  });
}

function RuleForm({
  strategy,
  rule,
  categories,
  items,
  onClose,
}: {
  strategy: UpsellStrategy;
  rule: UpsellRule | null;
  categories: QrCategory[];
  items: QrMenuItem[];
  onClose: () => void;
}) {
  const [form, setForm, clearFormDraft] = useFormDraft<Required<Omit<UpsellInput, "id">>>(RULE_DRAFT, rule?.id ?? "new", {
    strategy,
    sourceItemId: rule?.sourceItemId ?? "",
    sourceSizeId: rule?.sourceSizeId ?? null,
    targetItemId: rule?.targetItemId ?? "",
    targetSizeId: rule?.targetSizeId ?? null,
    action: rule?.action ?? "replace",
    headline: rule?.headline ?? "",
  });
  const save = useAction(saveUpsell);
  const source = items.find((i) => i.id === form.sourceItemId);
  const target = items.find((i) => i.id === form.targetItemId);
  const close = () => {
    clearFormDraft();
    onClose();
  };
  const priceOf = (item: QrMenuItem | undefined, sizeId: string | null) =>
    !item ? null : item.sizes.length ? (item.sizes.find((z) => z.id === sizeId)?.pricePaise ?? null) : item.pricePaise;
  const fromPaise = priceOf(source, form.sourceSizeId);
  const toPaise = priceOf(target, form.targetSizeId);
  const extra = fromPaise !== null && toPaise !== null ? upsellExtra(form.action, fromPaise, toPaise) : null;
  const sizeName = (item: QrMenuItem | undefined, id: string | null) => item?.sizes.find((z) => z.id === id)?.name;
  const ready = source && target && (target.sizes.length === 0 || form.targetSizeId);

  return (
    <form
      className="grid gap-4"
      onSubmit={async (e) => {
        e.preventDefault();
        if (await save.run({ ...(rule && { id: rule.id }), ...form })) close();
      }}
    >
      <DialogHeader>
        <DialogTitle>{rule ? "Edit upsell rule" : "Add upsell rule"}</DialogTitle>
        <DialogDescription>When a guest adds the first item, the second shows right under it with your button.</DialogDescription>
      </DialogHeader>

      <div className="grid gap-3 rounded-2xl border p-3">
        <Field label="When a guest adds" error={save.fieldErrors.sourceItemId}>
          <NativeSelect
            value={form.sourceItemId}
            onChange={(e) => setForm((f) => ({ ...f, sourceItemId: e.target.value, sourceSizeId: null }))}
            data-testid="upsell-source"
          >
            <option value="">Choose an item</option>
            <ItemOptions categories={categories} items={items} />
          </NativeSelect>
        </Field>
        {source && source.sizes.length > 0 && (
          <Field label="Size" hint="Any size: whichever size they add.">
            <NativeSelect
              value={form.sourceSizeId ?? ""}
              onChange={(e) => setForm((f) => ({ ...f, sourceSizeId: e.target.value || null }))}
              data-testid="upsell-source-size"
            >
              <option value="">Any size</option>
              {source.sizes.map((z) => (
                <option key={z.id} value={z.id}>
                  {z.name} · {formatRupeesShort(z.pricePaise)}
                </option>
              ))}
            </NativeSelect>
          </Field>
        )}
      </div>

      <div className="grid gap-3 rounded-2xl border p-3">
        <Field label="Suggest" error={save.fieldErrors.targetItemId}>
          <NativeSelect
            value={form.targetItemId}
            onChange={(e) => {
              const item = items.find((i) => i.id === e.target.value);
              // The biggest size is the usual premium pick.
              setForm((f) => ({ ...f, targetItemId: e.target.value, targetSizeId: item?.sizes.at(-1)?.id ?? null }));
            }}
            data-testid="upsell-target"
          >
            <option value="">Choose an item</option>
            <ItemOptions categories={categories} items={items} />
          </NativeSelect>
        </Field>
        {target && target.sizes.length > 0 && (
          <Field label="Size to suggest">
            <NativeSelect
              value={form.targetSizeId ?? ""}
              onChange={(e) => setForm((f) => ({ ...f, targetSizeId: e.target.value || null }))}
              data-testid="upsell-target-size"
            >
              <option value="">Choose a size</option>
              {target.sizes.map((z) => (
                <option key={z.id} value={z.id}>
                  {z.name} · {formatRupeesShort(z.pricePaise)}
                </option>
              ))}
            </NativeSelect>
          </Field>
        )}
      </div>

      <fieldset className="grid gap-2">
        <legend className="mb-1.5 text-sm font-medium">Button the guest sees</legend>
        <div className="grid grid-cols-2 gap-2" role="radiogroup">
          {ACTIONS.map((a) => {
            const on = form.action === a.key;
            return (
              <button
                key={a.key}
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => setForm((f) => ({ ...f, action: a.key }))}
                className={cn(
                  "grid gap-1 rounded-2xl border p-3 text-left transition-colors",
                  on ? "border-primary bg-primary/5 ring-1 ring-primary" : "hover:bg-muted/50",
                )}
                data-testid={`upsell-action-${a.key}`}
              >
                <span className="flex items-center gap-1.5 font-medium">
                  <a.icon className="size-4" aria-hidden /> {a.label}
                </span>
                <span className="text-xs text-muted-foreground">{a.text}</span>
              </button>
            );
          })}
        </div>
      </fieldset>

      <Field
        label="Headline (optional)"
        error={save.fieldErrors.headline}
        hint={`Left empty, guests see “${upsellHeadline({ action: form.action, headline: null })}”.`}
      >
        <Input
          value={form.headline}
          maxLength={HEADLINE_MAX}
          onChange={(e) => setForm((f) => ({ ...f, headline: e.target.value }))}
          placeholder={upsellHeadline({ action: form.action, headline: null })}
          data-testid="upsell-headline"
        />
      </Field>

      {ready && (
        <div className="rounded-2xl bg-zinc-950 p-3 text-zinc-50" aria-label="What the guest sees">
          <p className="text-[11px] font-semibold tracking-wider text-zinc-400 uppercase">Guest sees</p>
          <p className="mt-1 text-sm font-semibold text-amber-300">{upsellHeadline({ action: form.action, headline: form.headline })}</p>
          <div className="mt-2 flex items-center gap-3 rounded-xl bg-white/8 p-2.5">
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold">
                {target.name}
                {sizeName(target, form.targetSizeId) && <span className="text-zinc-400"> · {sizeName(target, form.targetSizeId)}</span>}
              </p>
              <p className="text-xs text-zinc-400 tabular-nums">
                {toPaise !== null && formatRupeesShort(toPaise)}
                {extra !== null && form.action === "replace" && extra > 0 && ` · only ${formatRupeesShort(extra)} more`}
              </p>
            </div>
            <span className="rounded-lg border border-amber-300/70 px-3 py-1.5 text-xs font-bold text-amber-300">
              {form.action === "replace" ? "Replace" : "Add"}
            </span>
          </div>
          {form.action === "replace" && extra !== null && extra < 0 && (
            <p className="mt-2 text-xs text-amber-300">This suggestion costs less than what they added.</p>
          )}
        </div>
      )}

      <DialogFooter>
        <Button type="button" variant="outline" onClick={close}>
          Cancel
        </Button>
        <Button type="submit" disabled={save.pending || !ready} data-testid="upsell-save">
          Save
        </Button>
      </DialogFooter>
    </form>
  );
}
