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
  const action = useAction(updateSection);
  return (
    <form
      className="grid gap-4"
      onSubmit={async (e) => {
        e.preventDefault();
        if (await action.run({ id: section.id, name, isActive })) onClose();
      }}
    >
      <DialogHeader>
        <DialogTitle>Edit {section.name}</DialogTitle>
        <DialogDescription>The URL (/staff/{section.slug}) and login username stay the same.</DialogDescription>
      </DialogHeader>
      <Field label="Display name" error={action.fieldErrors.name}>
        <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={SECTION_NAME_MAX} className="h-10" required />
      </Field>
      <label className="flex items-center gap-3 text-sm">
        <Switch checked={isActive} onCheckedChange={setActive} />
        {isActive ? "Active — staff can sign in" : "Inactive — staff login blocked"}
      </label>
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
