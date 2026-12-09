import { vistaKey } from "./vista-products";

/**
 * Overall closing across the locations: Gold, Lobby and Lounge counted together.
 * A shortage in one location may be covered by an excess in another, so the stock
 * is judged on the totals:
 *
 *   Vista closing total  = Gold sheet + Lobby + Lounge sheet  (from the uploaded Vista sheets)
 *   Physical total       = Gold + Lobby + Lounge closing counts
 *   Difference           = Physical total − Vista closing total
 *                          (negative: shortage, positive: excess, zero: OK)
 *
 * A location that did not count a product adds 0 to the physical total; when Vista
 * shows stock there, the row says so. All sums are exact (integer thousandths).
 */

export type VistaRowIn = { name: string; vistaClosing: number | null };

export type OverallStatus =
  "Shortage" | "Excess" | "OK" | "Not counted" | "Not stocked";

export type OverallRow = {
  slNo: number;
  name: string;
  vistaGold: number | null;
  vistaLobbyLounge: number | null;
  vistaTotal: number | null;
  physicalGold: number | null;
  physicalLobby: number | null;
  physicalLounge: number | null;
  physicalTotal: number | null;
  /** Physical − Vista for the location; null when the location did not count it. */
  diffGold: number | null;
  diffLobbyLounge: number | null;
  /** Physical total − Vista total; null when nothing was counted anywhere. */
  difference: number | null;
  status: OverallStatus;
  remarks: string;
};

export type OverallSummary = {
  shortage: number;
  excess: number;
  ok: number;
  notCounted: number;
  /** Sums of the shortages (as a positive number) and of the excesses. */
  shortageQty: number;
  excessQty: number;
  /** Rows where one location's shortage is covered by another's excess. */
  covered: number;
};

const M = 1000;
const milli = (n: number) => Math.round(n * M);
const out = (m: number | null) => (m === null ? null : m / M);
const add = (...xs: (number | null)[]) =>
  xs.every((x) => x === null)
    ? null
    : xs.reduce<number>((t, x) => t + (x ?? 0), 0);

/** First figure per product (by vistaKey); later duplicates are reported. */
function index(rows: VistaRowIn[]) {
  const map = new Map<string, { name: string; value: number | null }>();
  const duplicates = new Set<string>();
  for (const r of rows) {
    const key = vistaKey(r.name);
    if (map.has(key)) duplicates.add(key);
    else
      map.set(key, {
        name: r.name,
        value: r.vistaClosing === null ? null : milli(r.vistaClosing),
      });
  }
  return { map, duplicates };
}

export function computeOverall(input: {
  gold: VistaRowIn[];
  lobbyLounge: VistaRowIn[];
  /** vistaKey → closing count in thousandths, per section. */
  physical: {
    gold: Map<string, number>;
    lobby: Map<string, number>;
    lounge: Map<string, number>;
  };
}): { rows: OverallRow[]; summary: OverallSummary } {
  const g = index(input.gold);
  const ll = index(input.lobbyLounge);
  // Products in sheet order: the Gold sheet's, then any only on the Lobby + Lounge sheet.
  const keys = [
    ...g.map.keys(),
    ...[...ll.map.keys()].filter((k) => !g.map.has(k)),
  ];

  const summary: OverallSummary = {
    shortage: 0,
    excess: 0,
    ok: 0,
    notCounted: 0,
    shortageQty: 0,
    excessQty: 0,
    covered: 0,
  };
  const rows = keys.map((key, i): OverallRow => {
    const name = (g.map.get(key) ?? ll.map.get(key))!.name;
    const vG = g.map.get(key)?.value ?? null;
    const vL = ll.map.get(key)?.value ?? null;
    const pG = input.physical.gold.get(key) ?? null;
    const pLo = input.physical.lobby.get(key) ?? null;
    const pLu = input.physical.lounge.get(key) ?? null;
    const pLL = add(pLo, pLu);
    const vTotal = add(vG, vL);
    const pTotal = add(pG, pLo, pLu);
    const dG = pG === null ? null : pG - (vG ?? 0);
    const dLL = pLL === null ? null : pLL - (vL ?? 0);

    const remarks: string[] = [];
    if (g.duplicates.has(key))
      remarks.push("Listed twice in the Gold sheet; the first row is used");
    if (ll.duplicates.has(key))
      remarks.push(
        "Listed twice in the Lobby + Lounge sheet; the first row is used",
      );
    if (pG === null && (vG ?? 0) !== 0)
      remarks.push(`Gold not counted (Vista ${out(vG)})`);
    if (pLL === null && (vL ?? 0) !== 0)
      remarks.push(`Lobby + Lounge not counted (Vista ${out(vL)})`);

    let status: OverallStatus;
    let difference: number | null = null;
    if (pTotal === null) {
      status = (vTotal ?? 0) === 0 ? "Not stocked" : "Not counted";
      if (status === "Not counted") summary.notCounted++;
    } else {
      difference = pTotal - (vTotal ?? 0);
      status = difference < 0 ? "Shortage" : difference > 0 ? "Excess" : "OK";
      if (status === "Shortage") {
        summary.shortage++;
        summary.shortageQty -= difference;
      } else if (status === "Excess") {
        summary.excess++;
        summary.excessQty += difference;
      } else summary.ok++;
      if (dG !== null && dLL !== null && Math.sign(dG) * Math.sign(dLL) < 0) {
        const [shortAt, short, overAt, over] =
          dG < 0
            ? ["Gold", -dG, "Lobby + Lounge", dLL]
            : ["Lobby + Lounge", -dLL, "Gold", dG];
        remarks.push(
          `${shortAt} short ${out(short)}, ${overAt} excess ${out(over)}: ${
            difference === 0
              ? "covered"
              : difference < 0
                ? "partly covered"
                : "covered, with excess left"
          }`,
        );
        if (difference >= 0) summary.covered++;
      }
    }

    return {
      slNo: i + 1,
      name,
      vistaGold: out(vG),
      vistaLobbyLounge: out(vL),
      vistaTotal: out(vTotal),
      physicalGold: out(pG),
      physicalLobby: out(pLo),
      physicalLounge: out(pLu),
      physicalTotal: out(pTotal),
      diffGold: out(dG),
      diffLobbyLounge: out(dLL),
      difference: out(difference),
      status,
      remarks: remarks.join("; "),
    };
  });
  summary.shortageQty /= M;
  summary.excessQty /= M;
  return { rows, summary };
}
