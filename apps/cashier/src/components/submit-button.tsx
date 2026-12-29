"use client";

import { useEffect, useRef, useState } from "react";
import { useFormStatus } from "react-dom";
import { Loader2 } from "lucide-react";
import { Button } from "@kg/ui/button";
import { cn } from "cn";

type Props = React.ComponentProps<typeof Button> & { pendingLabel?: string };

/**
 * Submit button that shows a spinner the moment it is pressed. Works for
 * server-action forms (useFormStatus) and for plain GET forms that load a new page.
 */
export function SubmitButton({ children, pendingLabel, disabled, className, ...props }: Props) {
  const { pending: actionPending } = useFormStatus();
  const [navPending, setNavPending] = useState(false);
  const ref = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const form = ref.current?.form;
    if (!form || (form.getAttribute("method") ?? "").toLowerCase() !== "get") return;
    // A file export stays on the page, so there is nothing to wait for.
    if (new URL(form.action, location.href).pathname.startsWith("/api/")) return;
    const onSubmit = () => setNavPending(true);
    // Coming back with the browser's Back button restores the page as it was left.
    const onPageShow = () => setNavPending(false);
    form.addEventListener("submit", onSubmit);
    window.addEventListener("pageshow", onPageShow);
    return () => {
      form.removeEventListener("submit", onSubmit);
      window.removeEventListener("pageshow", onPageShow);
    };
  }, []);

  const pending = actionPending || navPending;
  return (
    <Button
      ref={ref}
      type="submit"
      disabled={disabled || actionPending}
      aria-busy={pending || undefined}
      // While busy the spinner takes the place of the button's own icon.
      className={cn(pending && "[&>svg:not(.animate-spin)]:hidden", className)}
      {...props}
    >
      {pending && <Loader2 className="animate-spin" aria-hidden />}
      {pending && pendingLabel ? pendingLabel : children}
    </Button>
  );
}
