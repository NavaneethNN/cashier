import "server-only";
import { eq } from "drizzle-orm";
import { cache } from "react";
import { db } from "@/db";
import { appSettings } from "@/db/schema";
import { cleanQrSetting, QR_SETTING_KEY, type QrSetting } from "@/lib/qr/settings";

/** Admin → Settings → QR ordering (off when never set). Read once per request. */
export const getQrSetting = cache(async (): Promise<QrSetting> => {
  const [row] = await db.select({ value: appSettings.value }).from(appSettings).where(eq(appSettings.key, QR_SETTING_KEY));
  return cleanQrSetting(row?.value);
});
