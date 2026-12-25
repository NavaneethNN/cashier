import { OpeningWorkspace, type OpeningCardData } from "@/components/opening-entry";
import { type CountShift, parseShiftParam } from "@/lib/count-shift";
import { getOpeningScreen } from "@/lib/data/openings";
import { formatDateTime, getBusinessDate } from "@/lib/dates";
import { OPERATION_MODE_HINT, OPERATION_MODE_LABEL } from "@/lib/operation-mode";
import { one, parseDate } from "@/lib/search-params";

/**
 * The physical opening screen (the store person's home, and Admin → Physical Opening):
 * a date, Morning or Evening, and one section at a time (Gold, Lobby, Lounge, Kitchen),
 * picked from tabs. Both shifts' sections are sent at once so switching is instant and
 * figures typed in one section stay while another is open. The caller checks who may see it.
 */
export async function OpeningScreen({ searchParams, basePath }: { searchParams: Record<string, string | string[] | undefined>; basePath: string }) {
  const today = getBusinessDate();
  const date = parseDate(searchParams.date, today);
  const shift: CountShift = parseShiftParam(one(searchParams.shift)) ?? "MORNING";
  const { mode, cards } = await getOpeningScreen(date);
  const data: OpeningCardData[] = cards.map((c) => ({ ...c, saved: c.saved ? { ...c.saved, at: formatDateTime(c.saved.at) } : null }));

  return (
    <OpeningWorkspace
      // A new date (or new data after a save) starts from what the server sent.
      key={date}
      date={date}
      today={today}
      basePath={basePath}
      initialShift={shift}
      initialSection={one(searchParams.section) ?? null}
      modeNote={`${OPERATION_MODE_LABEL[mode]}: ${OPERATION_MODE_HINT[mode]}`}
      cards={data}
    />
  );
}
