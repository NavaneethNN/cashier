import "server-only";
import { db } from "@/db";
import { eq } from "drizzle-orm";
import { products, users, vistaUploads } from "@/db/schema";
import {
  computeOverall,
  type OverallRow,
  type OverallSummary,
  type VistaRowIn,
} from "@/lib/vista-overall";
import { getSections } from "@/lib/data/sections";
import { getEntriesWithItems } from "@/lib/data/stock";
import { VISTA_PRODUCTS, vistaKey } from "@/lib/vista-products";
import {
  closingTotals,
  UPLOAD_SHEETS,
  type ClosingTotals,
  type FilledVistaSheet,
  fillVistaSheet,
  VISTA_SHEETS,
  type VistaSheetKey,
} from "@/lib/vista-sheet";

/** Product id → name, for products whose name is on the Vista sheet. */
async function vistaProductNames(): Promise<Map<string, string>> {
  const onSheet = new Set(VISTA_PRODUCTS.map(vistaKey));
  const rows = await db
    .select({ id: products.id, name: products.productName })
    .from(products);
  return new Map(
    rows
      .filter((r) => onSheet.has(vistaKey(r.name)))
      .map((r) => [r.id, r.name]),
  );
}

/** The Vista sheets for a business date, filled from the latest closing counts. */
export async function getVistaSheets(
  date: string,
  keys: VistaSheetKey[] = VISTA_SHEETS.map((s) => s.key),
): Promise<FilledVistaSheet[]> {
  const [sections, entries, productNames] = await Promise.all([
    getSections(),
    getEntriesWithItems(date, date),
    vistaProductNames(),
  ]);
  return keys.map((key) =>
    fillVistaSheet({ key, date, sections, entries, productNames }),
  );
}

/**
 * The summed closing counts of a sheet's sections, keyed by product name, for
 * filling an uploaded Vista sheet. Any product (by its current name) can match a row.
 */
export async function getClosingTotals(
  date: string,
  key: VistaSheetKey,
): Promise<ClosingTotals & { names: Map<string, string> }> {
  const [sections, entries, rows] = await Promise.all([
    getSections(),
    getEntriesWithItems(date, date),
    db.select({ id: products.id, name: products.productName }).from(products),
  ]);
  const productNames = new Map(rows.map((r) => [r.id, r.name]));
  const totals = closingTotals({ key, sections, entries, productNames });
  return {
    ...totals,
    names: new Map(rows.map((r) => [vistaKey(r.name), r.name])),
  };
}

export type VistaUploadInfo = {
  sheet: (typeof UPLOAD_SHEETS)[number];
  fileName: string;
  uploadedAt: Date;
  uploadedBy: string | null;
  rows: VistaRowIn[];
};

/** Saves (or replaces) the Vista Closing figures of an uploaded sheet. */
export async function saveVistaUpload(opts: {
  date: string;
  sheet: (typeof UPLOAD_SHEETS)[number];
  fileName: string;
  rows: VistaRowIn[];
  userId: string;
}): Promise<void> {
  const values = {
    businessDate: opts.date,
    sheet: opts.sheet,
    fileName: opts.fileName.slice(0, 255),
    rows: opts.rows,
    uploadedBy: opts.userId,
    uploadedAt: new Date(),
  };
  await db
    .insert(vistaUploads)
    .values(values)
    .onConflictDoUpdate({
      target: [vistaUploads.businessDate, vistaUploads.sheet],
      set: {
        fileName: values.fileName,
        rows: values.rows,
        uploadedBy: values.uploadedBy,
        uploadedAt: values.uploadedAt,
      },
    });
}

/** The Vista sheets uploaded for a date, by sheet. */
export async function getVistaUploads(
  date: string,
): Promise<Map<string, VistaUploadInfo>> {
  const rows = await db
    .select({
      sheet: vistaUploads.sheet,
      fileName: vistaUploads.fileName,
      uploadedAt: vistaUploads.uploadedAt,
      uploadedBy: users.fullName,
      rows: vistaUploads.rows,
    })
    .from(vistaUploads)
    .leftJoin(users, eq(users.id, vistaUploads.uploadedBy))
    .where(eq(vistaUploads.businessDate, date));
  return new Map(
    rows.map((r) => [
      r.sheet,
      { ...r, rows: r.rows as VistaRowIn[] } as VistaUploadInfo,
    ]),
  );
}

export type Overall =
  | { ready: false; missing: string[] }
  | {
      ready: true;
      rows: OverallRow[];
      summary: OverallSummary;
      sources: string[];
      notClosed: string[];
    };

/**
 * Overall closing for a date: needs both Vista sheets uploaded and the Gold, Lobby
 * and Lounge closing counts submitted. Uses the counts as they are now.
 */
export async function getOverall(date: string): Promise<Overall> {
  const [uploads, sections, entries, rows] = await Promise.all([
    getVistaUploads(date),
    getSections(),
    getEntriesWithItems(date, date),
    db.select({ id: products.id, name: products.productName }).from(products),
  ]);
  const productNames = new Map(rows.map((r) => [r.id, r.name]));
  const per = (slug: string) =>
    closingTotals({
      key: "gold",
      slugs: [slug],
      sections,
      entries,
      productNames,
    });
  const gold = per("gold");
  const lobby = per("lobby");
  const lounge = per("lounge");

  const missing: string[] = [];
  if (!uploads.has("gold")) missing.push("Gold Vista sheet not uploaded");
  if (!uploads.has("lobby-lounge"))
    missing.push("Lobby + Lounge Vista sheet not uploaded");
  for (const t of [gold, lobby, lounge])
    for (const w of t.waitingFor) missing.push(`${w} closing not submitted`);
  if (missing.length) return { ready: false, missing };

  const { rows: overallRows, summary } = computeOverall({
    gold: uploads.get("gold")!.rows,
    lobbyLounge: uploads.get("lobby-lounge")!.rows,
    physical: { gold: gold.totals, lobby: lobby.totals, lounge: lounge.totals },
  });
  const sources = (["gold", "lobby-lounge"] as const).map((k) => {
    const u = uploads.get(k)!;
    return `${k === "gold" ? "Gold" : "Lobby + Lounge"}: ${u.fileName}`;
  });
  return {
    ready: true,
    rows: overallRows,
    summary,
    sources,
    notClosed: [...gold.notClosed, ...lobby.notClosed, ...lounge.notClosed],
  };
}
