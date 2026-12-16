import type { ReactNode } from "react"
import { Filter } from "lucide-react"
import { SubmitButton } from "@/components/submit-button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { NativeSelect } from "@/components/ui/native-select"
import type { SectionInfo } from "@/lib/data/sections"
import { formatDate } from "@/lib/dates"

/**
 * Plain GET form: filters live in the URL, work without client JavaScript,
 * and every view is bookmarkable/shareable.
 */
export function FilterForm({ children, action }: { children: ReactNode; action?: string }) {
  return (
    <form method="get" action={action} className="flex flex-wrap items-end gap-3 rounded-xl border bg-card p-3">
      {children}
      <SubmitButton size="lg" variant="secondary">
        <Filter /> Apply
      </SubmitButton>
    </form>
  )
}

export function DateInput({ name, label, value }: { name: string; label: string; value: string }) {
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={`f-${name}`} className="text-xs text-muted-foreground">
        {label} <span className="font-normal">({formatDate(value)})</span>
      </Label>
      <Input id={`f-${name}`} type="date" name={name} defaultValue={value} className="h-9 w-40" required />
    </div>
  )
}

export function SectionSelect({ sections, value, name = "section" }: { sections: SectionInfo[]; value?: string; name?: string }) {
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={`f-${name}`} className="text-xs text-muted-foreground">
        Section
      </Label>
      <NativeSelect id={`f-${name}`} name={name} defaultValue={value ?? ""} className="w-40">
        <option value="">All sections</option>
        {sections.map((s) => (
          <option key={s.id} value={s.slug}>
            {s.name}
          </option>
        ))}
      </NativeSelect>
    </div>
  )
}
