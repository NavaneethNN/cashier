"use client"

import { useState } from "react"
import { Lock, LockOpen } from "lucide-react"
import { closeStockDay, closeStockEntry, reopenStockEntry } from "@/actions/admin-stock"
import { ConfirmDialog } from "@/components/confirm-dialog"
import { Button } from "@/components/ui/button"
import { useAction } from "@/hooks/use-action"

type Props = { className?: string }

/** Locks one completed count so staff can no longer edit it. */
export function CloseEntryButton({ entryId, sectionName, className }: Props & { entryId: string; sectionName: string }) {
  return (
    <Confirmed
      className={className}
      icon={<Lock />}
      label="Close stock"
      title={`Close ${sectionName} stock?`}
      description="Staff will no longer be able to edit these counts. You can reopen it later if needed."
      run={() => closeStockEntry(entryId)}
    />
  )
}

/** Unlocks a closed count so staff can edit it again. */
export function ReopenEntryButton({ entryId, sectionName, className }: Props & { entryId: string; sectionName: string }) {
  return (
    <Confirmed
      className={className}
      variant="outline"
      icon={<LockOpen />}
      label="Reopen"
      title={`Reopen ${sectionName} stock?`}
      description="Staff will be able to edit these counts again until you close it."
      run={() => reopenStockEntry(entryId)}
    />
  )
}

/** Closes every section whose count is complete for a date. */
export function CloseDayButton({ date, count, className }: Props & { date: string; count: number }) {
  return (
    <Confirmed
      className={className}
      icon={<Lock />}
      label={`Close ${count} completed`}
      title={`Close stock for ${count} section${count === 1 ? "" : "s"}?`}
      description="Every section with its closing count submitted will be locked for staff. Sections still counting are not affected."
      run={() => closeStockDay(date)}
    />
  )
}

function Confirmed({
  icon,
  label,
  title,
  description,
  run,
  variant = "default",
  className,
}: {
  icon: React.ReactNode
  label: string
  title: string
  description: string
  run: () => ReturnType<typeof closeStockEntry>
  variant?: "default" | "outline"
  className?: string
}) {
  const [open, setOpen] = useState(false)
  const action = useAction(run)
  return (
    <>
      <Button size="lg" variant={variant} className={className} onClick={() => setOpen(true)}>
        {icon} {label}
      </Button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title={title}
        description={description}
        confirmLabel={label}
        pending={action.pending}
        onConfirm={async () => {
          await action.run()
          setOpen(false)
        }}
      />
    </>
  )
}
