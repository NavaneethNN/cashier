import "server-only";
import { allowedCountShifts, type CountShift, defaultCountShift, parseShiftParam } from "@/lib/count-shift";
import { WEEK_OFF } from "@/lib/shifts";
import { getMyShift } from "./shifts";

/**
 * The closing a staff page works on: the one picked on screen if the person's
 * roster shift may fill it, else the one their shift counts. `choices` are the
 * closings they may pick (a Mid shift: the morning closing only).
 */
export async function staffShift(
  param: unknown,
  userId: string,
  businessDate: string,
): Promise<{ shift: CountShift; choices: CountShift[] }> {
  const mine = await getMyShift(userId, businessDate);
  const worksAs = mine && mine !== WEEK_OFF ? mine.worksAs : null;
  const choices = allowedCountShifts(worksAs);
  const picked = parseShiftParam(Array.isArray(param) ? param[0] : param);
  const shift = picked && choices.includes(picked) ? picked : defaultCountShift(worksAs);
  return { shift: choices.includes(shift) ? shift : choices[0], choices };
}
