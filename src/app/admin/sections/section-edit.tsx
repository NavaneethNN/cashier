"use client";

import { useState } from "react";
import { Loader2, Pencil } from "lucide-react";
import { updateSection } from "@/actions/settings";
import { Field } from "@/components/field";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { useAction } from "@/hooks/use-action";
import { SECTION_NAME_MAX } from "@/lib/constants";
import type { SectionInfo } from "@/lib/data/sections";

export function SectionEditButton({ section }: { section: SectionInfo }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="ghost" size="sm" onClick={() => setOpen(true)}>
        <Pencil /> Edit
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>{open && <SectionForm section={section} onClose={() => setOpen(false)} />}</DialogContent>
      </Dialog>
    </>
  );
}

function SectionForm({ section, onClose }: { section: SectionInfo; onClose: () => void }) {
  const [name, setName] = useState(section.name);
  const [isActive, setActive] = useState(section.isActive);
  const [countsStock, setCountsStock] = useState(section.countsStock);
  const [declaresCash, setDeclaresCash] = useState(section.declaresCash);
  const action = useAction(updateSection);
  return (
    <form
      className="grid gap-4"
      onSubmit={async (e) => {
        e.preventDefault();
        if (await action.run({ id: section.id, name, isActive, countsStock, declaresCash })) onClose();
      }}
    >
      <DialogHeader>
        <DialogTitle>Edit {section.name}</DialogTitle>
        <DialogDescription>What people rostered here do. Changes apply now, to today and to earlier days not locked yet.</DialogDescription>
      </DialogHeader>
      <Field label="Display name" error={action.fieldErrors.name}>
        <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={SECTION_NAME_MAX} className="h-10" required />
      </Field>
      <label className="flex items-center gap-3 text-sm">
        <Switch checked={isActive} onCheckedChange={setActive} />
        {isActive ? "Active" : "Inactive: hidden from the roster and counting"}
      </label>
      <div className="grid gap-3 rounded-xl border p-3">
        <label className="flex items-center gap-3 text-sm">
          <Switch checked={countsStock} onCheckedChange={setCountsStock} data-testid="section-counts-stock" />
          <span>
            Counts stock <span className="block text-xs text-muted-foreground">People here fill the closing count</span>
          </span>
        </label>
        <label className="flex items-center gap-3 text-sm">
          <Switch checked={declaresCash} onCheckedChange={setDeclaresCash} data-testid="section-declares-cash" />
          <span>
            Declares cash <span className="block text-xs text-muted-foreground">People here declare their cash and card</span>
          </span>
        </label>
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
