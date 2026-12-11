import "server-only";
import { type CountShift, defaultCountShift, parseShiftParam } from "@/lib/count-shift";
import { WEEK_OFF } from "@/lib/shifts";
import { getMyShift } from "./shifts";

/** The closing a staff page works on: the one picked on screen, else the one the person's roster shift counts. */
export async function staffShift(param: unknown, userId: string, businessDate: string): Promise<CountShift> {
  const picked = parseShiftParam(Array.isArray(param) ? param[0] : param);
  if (picked) return picked;
  const mine = await getMyShift(userId, businessDate);
  return defaultCountShift(mine && mine !== WEEK_OFF ? mine.worksAs : null);
}
