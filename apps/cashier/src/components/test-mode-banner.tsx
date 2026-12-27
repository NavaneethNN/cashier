import Link from "next/link";
import { TestModeStrip } from "@kg/ui/test-mode-strip";
import { getSession } from "@/lib/auth/dal";
import { getTestMode } from "@kg/core/test-mode";
import { can } from "@/lib/permissions";

/** A bar on every page while test mode is on, so nobody takes test entries for real ones. */
export async function TestModeBanner() {
  const [mode, session] = await Promise.all([getTestMode(), getSession()]);
  if (!mode.enabled) return null;
  return (
    <TestModeStrip>
      Test mode · entries are not recorded as live data
      {session && can(session.access, "test_mode") && (
        <Link href="/admin/test-mode" className="ml-2 underline underline-offset-2">
          Manage
        </Link>
      )}
    </TestModeStrip>
  );
}
