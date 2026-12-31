import "server-only";
import { cache } from "react";
import { eq } from "drizzle-orm";
import { db } from "@kg/db";
import { appSettings } from "@kg/db/schema";
import { CLOSING_COLUMNS_KEY, type ClosingColumnsSetting, readClosingColumns } from "@/lib/closing-columns";

/** Which optional Stock Closing columns are turned on (Admin → Settings → Stock). Shared by real and test mode. */
export const getClosingColumns = cache(async (): Promise<ClosingColumnsSetting> => {
  const [row] = await db.select({ value: appSettings.value }).from(appSettings).where(eq(appSettings.key, CLOSING_COLUMNS_KEY));
  return readClosingColumns(row?.value);
});
