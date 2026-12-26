import Link from "next/link";
import { FlaskConical } from "lucide-react";
import { getSession } from "@/lib/auth/dal";
import { getTestMode } from "@/lib/data/mode";
import { can } from "@/lib/permissions";

/** A bar on every page while test mode is on, so nobody takes test entries for real ones. */
export async function TestModeBanner() {
  const [mode, session] = await Promise.all([getTestMode(), getSession()]);
  if (!mode.enabled) return null;
  return (
    <div role="status" data-testid="test-mode-banner" className="bg-warning px-4 py-1.5 text-center text-sm font-medium text-white">
      <FlaskConical className="mr-1.5 inline size-4 align-[-3px]" />
      Test mode · entries are not recorded as live data
      {session && can(session.access, "test_mode") && (
        <Link href="/admin/test-mode" className="ml-2 underline underline-offset-2">
          Manage
        </Link>
      )}
    </div>
  );
}
