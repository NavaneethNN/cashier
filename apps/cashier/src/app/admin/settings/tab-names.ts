/** The subjects of the Settings page (`?tab=`). */
export const SETTINGS_TABS = ["stock", "cash", "qr", "account"] as const;
export type SettingsTab = (typeof SETTINGS_TABS)[number];

export const settingsTab = (v: string | undefined): SettingsTab => SETTINGS_TABS.find((t) => t === v) ?? "stock";
