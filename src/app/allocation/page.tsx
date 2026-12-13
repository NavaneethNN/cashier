import { Suspense } from "react";
import { redirect } from "next/navigation";
import { requireAllocator } from "@/lib/auth/dal";

/*
 * The separate duty allocation screen is switched off for now: all allocation
 * (Lobby, Lounge, Gold, Kitchen and shifts) is done on the Daily Roster, which
 * alone decides who counts which section. Old sheets stay in the database
 * (duty_allocations); ./board.tsx is kept for when the sheets come back.
 */
export default function AllocationPage() {
  return (
    <Suspense>
      <ToRoster />
    </Suspense>
  );
}

async function ToRoster(): Promise<null> {
  const session = await requireAllocator();
  redirect(session.role === "ADMIN" ? "/admin/roster" : "/staff");
}
