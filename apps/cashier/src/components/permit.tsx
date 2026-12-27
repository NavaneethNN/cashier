"use client";

import Link from "next/link";
import { createContext, useContext, useMemo, type ComponentProps, type ReactNode } from "react";
import { Eye } from "lucide-react";
import { type Access, type Area, can, canLockStock, openAreas } from "@/lib/permissions";

type Permit = { canEdit: boolean; canLock: boolean; open: Area[] };

/** Without a provider nothing can be changed (the server checks every change again in any case). */
const PermitContext = createContext<Permit>({ canEdit: false, canLock: false, open: [] });

/** What the signed-in person may do on this screen, for the controls inside it. Says so when they can only look. */
export function PermitProvider({ access, area, children }: { access: Access; area: Area; children: ReactNode }) {
  const value = useMemo(
    () => ({ canEdit: can(access, area, "EDIT"), canLock: canLockStock(access), open: openAreas(access).map((a) => a.key) }),
    [access, area],
  );
  return (
    <PermitContext.Provider value={value}>
      {!value.canEdit && <ReadOnlyNote />}
      {children}
    </PermitContext.Provider>
  );
}

export const usePermit = () => useContext(PermitContext);

function ReadOnlyNote() {
  return (
    <p className="flex items-center gap-2 rounded-xl border bg-muted/40 px-3 py-2 text-sm text-muted-foreground" data-testid="read-only">
      <Eye className="size-4 shrink-0" aria-hidden /> Read only. You can look and download, but not change anything here.
    </p>
  );
}

/** Shown only to people who may change this screen. */
export function EditOnly({ children }: { children: ReactNode }) {
  return usePermit().canEdit ? children : null;
}

/** Shown only to people who may lock and unlock the stock closing. */
export function LockOnly({ children }: { children: ReactNode }) {
  return usePermit().canLock ? children : null;
}

/** A link to another area: plain text for someone whose role does not open it. */
export function AreaLink({ area, children, className, ...props }: ComponentProps<typeof Link> & { area: Area }) {
  if (!usePermit().open.includes(area)) return <span>{children}</span>;
  return (
    <Link className={className} {...props}>
      {children}
    </Link>
  );
}
