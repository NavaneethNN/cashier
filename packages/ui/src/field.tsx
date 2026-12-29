import { cloneElement, isValidElement, useId, type ReactElement, type ReactNode } from "react";
import { cn } from "cn";
import { Label } from "./label";

type ControlProps = { id?: string; "aria-invalid"?: boolean; "aria-describedby"?: string };

/**
 * Label + control + inline error/hint. The label, error and hint are wired to
 * the control (id / aria-describedby / aria-invalid) automatically.
 */
export function Field({
  label,
  htmlFor,
  error,
  hint,
  className,
  children,
}: {
  label: ReactNode;
  htmlFor?: string;
  error?: string;
  hint?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  const generated = useId();
  const control = isValidElement<ControlProps>(children) ? (children as ReactElement<ControlProps>) : null;
  const id = htmlFor ?? control?.props.id ?? `field-${generated}`;
  const messageId = `${id}-message`;
  const hasMessage = Boolean(error || hint);

  return (
    <div className={cn("grid gap-1.5", className)}>
      <Label htmlFor={id}>{label}</Label>
      {control
        ? cloneElement(control, {
            id,
            "aria-invalid": Boolean(error) || control.props["aria-invalid"],
            "aria-describedby": hasMessage ? messageId : control.props["aria-describedby"],
          })
        : children}
      {error ? (
        <p id={messageId} className="text-xs text-destructive" role="alert">
          {error}
        </p>
      ) : hint ? (
        <p id={messageId} className="text-xs text-muted-foreground">
          {hint}
        </p>
      ) : null}
    </div>
  );
}
