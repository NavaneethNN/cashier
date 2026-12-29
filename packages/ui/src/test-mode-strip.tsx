import type { ReactNode } from "react";
import { FlaskConical } from "lucide-react";

/** The bar shown on every page while test mode is on, so nobody takes test entries for real ones. */
export function TestModeStrip({ children }: { children: ReactNode }) {
  return (
    <div role="status" data-testid="test-mode-banner" className="bg-warning px-4 py-1.5 text-center text-sm font-medium text-white">
      <FlaskConical className="mr-1.5 inline size-4 align-[-3px]" />
      {children}
    </div>
  );
}
