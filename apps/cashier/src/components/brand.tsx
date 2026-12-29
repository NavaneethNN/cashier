import Image from "next/image";
import { cn } from "cn";

/** KG Cinemas logo badge (public/kg-cinemas-logo.png, transparent background). */
export function BrandLogo({ className, eager = false }: { className?: string; eager?: boolean }) {
  return (
    <Image
      src="/kg-cinemas-logo.png"
      alt="KG Cinemas"
      // Shown at 36-64 px; 64 keeps the requested files small yet sharp at 2x.
      width={64}
      height={64}
      loading={eager ? "eager" : "lazy"}
      className={cn("size-9 shrink-0 select-none", className)}
      draggable={false}
    />
  );
}

/** KG Cinemas wordmark: the logo badge with the app name beside it. */
export function Brand({ className, compact = false }: { className?: string; compact?: boolean }) {
  return (
    <div className={cn("flex items-center gap-2.5", className)}>
      <BrandLogo eager />
      {!compact && (
        <span className="leading-tight">
          <span className="block text-sm font-semibold tracking-wide">KG CINEMAS</span>
          <span className="block text-[11px] text-muted-foreground">Operations Management</span>
        </span>
      )}
    </div>
  );
}
