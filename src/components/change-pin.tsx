"use client";

import { useState } from "react";
import { KeyRound, Loader2 } from "lucide-react";
import { changeOwnPin } from "@/actions/staff";
import { Field } from "@/components/field";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useAction } from "@/hooks/use-action";

const digits = (v: string) => v.replace(/\D/g, "").slice(0, 4);

/** Opens the Change PIN form: an icon button (staff home), or with its label (`labelled`). */
export function ChangePinButton({ labelled = false }: { labelled?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      {labelled ? (
        <Button variant="outline" onClick={() => setOpen(true)} data-testid="change-pin">
          <KeyRound /> Change PIN
        </Button>
      ) : (
        <Button variant="outline" size="icon-lg" onClick={() => setOpen(true)} aria-label="Change PIN">
          <KeyRound />
        </Button>
      )}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>{open && <ChangePinForm onClose={() => setOpen(false)} />}</DialogContent>
      </Dialog>
    </>
  );
}

function ChangePinForm({ onClose }: { onClose: () => void }) {
  const [form, setForm] = useState({ current: "", pin: "" });
  const action = useAction(changeOwnPin);
  const pinInput = "h-12 text-center font-mono text-2xl tracking-[0.5em]";
  return (
    <form
      className="grid gap-4"
      onSubmit={async (e) => {
        e.preventDefault();
        if (await action.run(form)) onClose();
      }}
    >
      <DialogHeader>
        <DialogTitle>Change PIN</DialogTitle>
        <DialogDescription>Choose any 4-digit PIN.</DialogDescription>
      </DialogHeader>
      <Field label="Current PIN" error={action.fieldErrors.current}>
        <Input
          className={pinInput}
          type="password"
          inputMode="numeric"
          autoComplete="current-password"
          value={form.current}
          onChange={(e) => setForm({ ...form, current: digits(e.target.value) })}
          autoFocus
          required
        />
      </Field>
      <Field label="New PIN" error={action.fieldErrors.pin}>
        <Input
          className={pinInput}
          type="password"
          inputMode="numeric"
          autoComplete="new-password"
          value={form.pin}
          onChange={(e) => setForm({ ...form, pin: digits(e.target.value) })}
          required
        />
      </Field>
      <DialogFooter>
        <Button type="button" variant="outline" size="lg" onClick={onClose} disabled={action.pending}>
          Cancel
        </Button>
        <Button type="submit" size="lg" disabled={action.pending || form.current.length !== 4 || form.pin.length !== 4}>
          {action.pending ? <Loader2 className="animate-spin" /> : <KeyRound />} Change PIN
        </Button>
      </DialogFooter>
    </form>
  );
}
