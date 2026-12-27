"use client";

import { useState, type ReactNode } from "react";
import { Banknote, Package, QrCode, UserRound } from "lucide-react";
import { useHasDraft } from "@/lib/drafts";
import type { QrSetting } from "@kg/qr/settings";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@kg/ui/tabs";
import { QR_OPTIONS_DRAFT, qrOptionsBase } from "./qr-options";
import type { SettingsTab } from "./tab-names";

const TABS = [
  { id: "stock", label: "Stock", icon: Package },
  { id: "cash", label: "Cash & card", icon: Banknote },
  { id: "qr", label: "QR ordering", icon: QrCode },
  { id: "account", label: "Your account", icon: UserRound },
] as const satisfies { id: SettingsTab; label: string; icon: unknown }[];

/** The settings, one subject at a time. Every panel stays mounted, so unsaved input survives a look at another tab. */
export function SettingsTabs({ initialTab, qr, panels }: { initialTab: SettingsTab; qr: QrSetting; panels: Record<SettingsTab, ReactNode> }) {
  const [tab, setTab] = useState<SettingsTab>(initialTab);
  const unsaved = useHasDraft(qr.enabled ? QR_OPTIONS_DRAFT : null, qrOptionsBase(qr));
  return (
    <Tabs
      value={tab}
      onValueChange={(v) => {
        setTab(v as SettingsTab);
        // Keep the selected tab in the URL so a reload returns here.
        window.history.replaceState(null, "", `?tab=${v}`);
      }}
      className="gap-6 lg:gap-8"
    >
      <div className="-mx-4 overflow-x-auto border-b px-4 sm:mx-0 sm:px-0">
        <TabsList variant="line" className="h-11! gap-2 p-0 sm:gap-4">
          {TABS.map(({ id, label, icon: Icon }) => (
            <TabsTrigger key={id} value={id} className="h-full flex-none px-2 after:bottom-0! after:bg-primary" data-testid={`settings-tab-${id}`}>
              <Icon className="max-sm:hidden" /> {label}
              {id === "qr" && unsaved && <span role="img" className="size-2 rounded-full bg-warning" aria-label="unsaved changes" />}
            </TabsTrigger>
          ))}
        </TabsList>
      </div>
      {TABS.map(({ id }) => (
        <TabsContent key={id} value={id} keepMounted className="max-w-5xl space-y-8">
          {panels[id]}
        </TabsContent>
      ))}
    </Tabs>
  );
}
