import Image from "next/image";
import { cn } from "cn";
import badge from "@/app/icon.png";

/** The cinema's badge and name, and the screen the guest is in, above a page's title. */
export function Brand({ className, screen }: { className?: string; screen?: string }) {
  return (
    <p className={cn("flex items-center justify-center gap-2.5 text-[15px] font-semibold", className)}>
      {/* Already small, and part of the app: nothing to resize. */}
      <Image src={badge} alt="" width={32} height={32} unoptimized priority className="size-8 rounded-full" /> KG Cinemas{screen && ` · ${screen}`}
    </p>
  );
}
