import { OpeningWorkspace, type OpeningCardData } from "@/components/opening-entry";
import { ShiftProducts } from "@/components/shift-products";
import { type CountShift, parseShiftParam } from "@/lib/count-shift";
import { getOpeningScreen, getOperationMode, getShiftProducts } from "@/lib/data/openings";
import { getCatalog } from "@/lib/data/catalog";
import { formatDateTime, getBusinessDate } from "@kg/core/dates";
import { OPERATION_MODE_HINT, OPERATION_MODE_LABEL } from "@/lib/operation-mode";
import { one, parseDate } from "@/lib/search-params";

/**
 * The physical opening screen (the store person's home, and Admin → Physical Opening):
 * a date, Morning or Evening, and one section at a time (Gold, Lobby, Lounge, Kitchen),
 * picked from tabs. Both shifts' sections are sent at once so switching is instant and
 * figures typed in one section stay while another is open. In Operation 2, a Shift products
 * tab sets which products are common to both shifts. The caller checks who may see it.
 */
export async function OpeningScreen({ searchParams, basePath }: { searchParams: Record<string, string | string[] | undefined>; basePath: string }) {
  const today = getBusinessDate();
  const date = parseDate(searchParams.date, today);
  const shift: CountShift = parseShiftParam(one(searchParams.shift)) ?? "MORNING";
  const [{ plan, cards }, operation, split, catalog] = await Promise.all([getOpeningScreen(date), getOperationMode(), getShiftProducts(), getCatalog()]);
  const mode = plan.mode;
  const ddmmyyyy = (iso: string) => iso.split("-").reverse().join("-");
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
      initialView={one(searchParams.view) === "products" ? "products" : "figures"}
      modeNote={`${OPERATION_MODE_LABEL[mode]}: ${OPERATION_MODE_HINT[mode]}${mode === "day" && date !== today ? " This date uses the shift products it had then." : ""}`}
      cards={data}
      // Operation 2 in force today: which products are common to both shifts (changes apply from today).
      shiftProducts={
        operation.mode === "day" ? (
          <ShiftProducts
            key={split.since ?? "never"}
            data={{
              common: split.common,
              groups: catalog.groups,
              version: split.since,
              today: ddmmyyyy(today),
              note: split.since
                ? `Last saved${split.byName ? ` by ${split.byName}` : ""} · ${formatDateTime(new Date(split.since))}${split.from ? `, in use from ${ddmmyyyy(split.from)}` : ""}.`
                : "Not set yet: every product is separate per shift.",
            }}
          />
        ) : undefined
      }
    />
  );
}
