"use client";

import { useState } from "react";
import { PauseCircle, PlayCircle } from "lucide-react";
import { setQrPaused } from "@/actions/qr-orders";
import { useAction } from "@/hooks/use-action";
import { Button } from "@kg/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@kg/ui/dialog";
import { Field } from "@kg/ui/field";
import { Textarea } from "@kg/ui/textarea";
import { MAX_PAUSE_NOTE } from "@kg/qr/settings";

const READY_NOTES = ["The kitchen is very busy. Please try again in 15 minutes.", "The counter is closed now. Please order at the counter when it opens."];

/** Stops new orders on every screen for now, with a message for guests, and takes them again. */
export function PauseOrdering({ paused, note, canPause }: { paused: boolean; note: string | null; canPause: boolean }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const action = useAction(setQrPaused);
  if (paused) {
    return (
      <div role="status" className="flex flex-wrap items-center gap-3 rounded-2xl border border-warning/60 bg-warning/10 p-3" data-testid="qr-paused">
        <PauseCircle className="size-5 shrink-0 text-warning" aria-hidden />
        <p className="min-w-0 flex-1 text-sm">
          <span className="font-semibold">Ordering is paused.</span> {note ? `Guests read: “${note}”` : "Guests are asked to try again soon."}
        </p>
        {canPause && (
          <Button disabled={action.pending} onClick={() => action.run({ paused: false })} data-testid="qr-resume">
            <PlayCircle /> Take orders again
          </Button>
        )}
      </div>
    );
  }
  if (!canPause) return null;
  return (
    <>
      <Button size="lg" variant="outline" onClick={() => setOpen(true)} aria-label="Pause ordering" data-testid="qr-pause">
        <PauseCircle /> <span className="hidden sm:inline">Pause ordering</span>
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-md">
          <form
            className="grid gap-4"
            onSubmit={async (e) => {
              e.preventDefault();
              if (await action.run({ paused: true, note: text })) setOpen(false);
            }}
          >
            <DialogHeader>
              <DialogTitle>Pause ordering?</DialogTitle>
              <DialogDescription>No new QR orders on any screen until you take orders again. Orders already placed stay.</DialogDescription>
            </DialogHeader>
            <Field label="Message for guests (optional)" error={action.fieldErrors.note}>
              <Textarea value={text} maxLength={MAX_PAUSE_NOTE} rows={2} onChange={(e) => setText(e.target.value)} data-testid="qr-pause-note" />
            </Field>
            <div className="grid gap-2">
              {READY_NOTES.map((n) => (
                <button key={n} type="button" onClick={() => setText(n)} className="rounded-xl border px-3 py-2 text-left text-sm hover:bg-muted">
                  {n}
                </button>
              ))}
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>
                Back
              </Button>
              <Button type="submit" disabled={action.pending} data-testid="qr-pause-save">
                Pause ordering
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
