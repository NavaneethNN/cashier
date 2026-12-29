import "server-only";
import { eq } from "drizzle-orm";
import { cache } from "react";
import { db } from "@kg/db";
import { appSettings } from "@kg/db/schema";
import { auditStatement } from "@kg/core/audit";
import { cleanQrSetting, QR_SETTING_KEY, type QrSetting, storedQrSetting } from "./settings";

/** Admin → Settings → QR ordering (off when never set). Read once per request. */
export const getQrSetting = cache(async (): Promise<QrSetting> => {
  const [row] = await db.select({ value: appSettings.value }).from(appSettings).where(eq(appSettings.key, QR_SETTING_KEY));
  return cleanQrSetting(row?.value);
});

/**
 * The statements that save a change to the QR setting (merged into what is stored) and its audit
 * row, for `atomic([...])`. `old` and `new` are what the audit log keeps.
 */
export function qrSettingWrite(
  current: QrSetting,
  patch: Partial<Omit<QrSetting, "since" | "byName">>,
  who: { userId: string; fullName: string },
  action: "QR_SETTING" | "QR_OPTIONS_SET" | "QR_PAYMENTS_SET" | "QR_PAUSED" | "QR_RESUMED" | "QR_SPEND_TARGET_SET",
  audit: { oldValue: unknown; newValue: unknown },
) {
  const value = { ...storedQrSetting(current), ...patch, since: new Date().toISOString(), byName: who.fullName };
  return [
    db
      .insert(appSettings)
      .values({ key: QR_SETTING_KEY, value, updatedBy: who.userId })
      .onConflictDoUpdate({ target: appSettings.key, set: { value, updatedBy: who.userId, updatedAt: new Date() } }),
    auditStatement({ userId: who.userId, action, entityType: "settings", entityId: QR_SETTING_KEY, ...audit }),
  ] as const;
}
