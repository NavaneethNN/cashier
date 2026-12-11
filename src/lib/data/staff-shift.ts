import "server-only";
import { type CountShift, defaultCountShift, parseShiftParam } from "@/lib/count-shift";
import { getRoster } from "@/lib/data/allocation";

/** The shift a staff page works on: the one picked on screen, else the person's roster shift. */
export async function staffShift(param: unknown, userId: string, businessDate: string): Promise<CountShift> {
  const picked = parseShiftParam(Array.isArray(param) ? param[0] : param);
  return picked ?? defaultCountShift((await getRoster(businessDate))[userId]);
}
