import type { ReactNode } from "react";
import { cn } from "cn";

/** One group of settings: its name and what it is for beside (on a phone, above) a card of rows. */
export function SettingGroup({
  title,
  description,
  changed,
  children,
  testId,
}: {
  title: string;
  description?: ReactNode;
  changed?: ReactNode;
  children: ReactNode;
  testId?: string;
}) {
  return (
    <section className="grid gap-3 lg:grid-cols-[15rem_minmax(0,1fr)] lg:gap-8" data-testid={testId}>
      <div className="space-y-1 lg:pt-4">
        <h2 className="font-semibold">{title}</h2>
        {description && <p className="text-sm text-muted-foreground">{description}</p>}
        {changed}
      </div>
      <div className="divide-y self-start overflow-hidden rounded-2xl border bg-card">{children}</div>
    </section>
  );
}

/** A setting's name and what it does on the left, its control on the right. `label` makes the whole row press the control. */
export function SettingRow({
  title,
  description,
  meta,
  control,
  label = false,
  className,
}: {
  title: ReactNode;
  description?: ReactNode;
  meta?: ReactNode;
  control?: ReactNode;
  label?: boolean;
  className?: string;
}) {
  const Row = label ? "label" : "div";
  return (
    <Row
      className={cn(
        "flex items-start justify-between gap-4 p-4 sm:items-center sm:gap-6 sm:px-5",
        label && "cursor-pointer has-[[data-disabled]]:cursor-default",
        className,
      )}
    >
      <span className="min-w-0 text-sm">
        <span className="flex items-center gap-2 font-medium">{title}</span>
        {description && <span className="mt-0.5 block text-muted-foreground">{description}</span>}
        {meta}
      </span>
      {control && <span className="flex shrink-0 items-center">{control}</span>}
    </Row>
  );
}

/** A note at the foot of a card. */
export function SettingNote({ children }: { children: ReactNode }) {
  return <div className="space-y-1 bg-muted/40 px-4 py-3 text-xs text-muted-foreground sm:px-5">{children}</div>;
}
