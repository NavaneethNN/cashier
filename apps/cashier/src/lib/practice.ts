import { maxClosing, parseOptionalQuantity, sameQuantity } from "@kg/core/quantity";

const NOTHING_COUNTED =
  "Enter the quantity of at least one product. Products this section does not have can be left blank.";

/*
 * Practice counting: the same rules as the real submit and edit (src/actions/stock.ts),
 * applied to a count kept only on the staff member's phone. Nothing is sent to the
 * server, so practice never appears in the admin's reports, dashboard or audit log.
 */

export type PracticeItem = {
  productId: string;
  productName: string;
  unit: string;
  /** null when the opening was not counted (it is optional). */
  opening: number | null;
  adjustment: number;
  /** null until the closing is submitted. */
  closing: number | null;
};

export type PracticeEntry = {
  status: "OPENING_COMPLETED" | "COMPLETED";
  /** Changes on every submit or edit (stands in for the real entry's updated_at). */
  version: string;
  openingAt: string | null;
  closingAt: string | null;
  items: PracticeItem[];
};

export type PracticeProduct = {
  productId: string;
  productName: string;
  unit: string;
};

export type PracticeResult =
  | { ok: true; entry: PracticeEntry; message: string }
  | { ok: false; error: string; fieldErrors?: Record<string, string> };

const fail = (
  error: string,
  fieldErrors?: Record<string, string>,
): PracticeResult => ({
  ok: false,
  error,
  ...(fieldErrors && Object.keys(fieldErrors).length ? { fieldErrors } : {}),
});

function newVersion(previous: string | null, now: Date): string {
  const iso = now.toISOString();
  return iso === previous
    ? `${iso}#${Math.random().toString(36).slice(2)}`
    : iso;
}

function sameProducts(
  products: PracticeProduct[],
  quantities: Record<string, string>,
): boolean {
  const known = new Set(products.map((p) => p.productId));
  return Object.keys(quantities).every((id) => known.has(id));
}

/** Submitting the opening count (optional), before any closing. */
export function practiceOpening(
  entry: PracticeEntry | null,
  products: PracticeProduct[],
  quantities: Record<string, string>,
  now = new Date(),
): PracticeResult {
  if (entry)
    return fail(
      "Opening stock has already been submitted. Use “Edit opening” to change it.",
    );
  if (products.length === 0)
    return fail("No products are assigned to this section yet.");
  if (!sameProducts(products, quantities))
    return fail("The product list has changed. Start a new practice count.");
  const errors: Record<string, string> = {};
  const items = products.map((p): PracticeItem => {
    const parsed = parseOptionalQuantity(quantities[p.productId]);
    if (!parsed.ok) errors[p.productId] = parsed.error;
    return {
      ...p,
      opening: parsed.ok ? parsed.value : null,
      adjustment: 0,
      closing: null,
    };
  });
  if (Object.keys(errors).length)
    return fail("Please correct the highlighted quantities.", errors);
  if (items.every((i) => i.opening === null)) return fail(NOTHING_COUNTED);
  return {
    ok: true,
    message: "Opening stock submitted (practice).",
    entry: {
      status: "OPENING_COMPLETED",
      version: newVersion(null, now),
      openingAt: now.toISOString(),
      closingAt: null,
      items,
    },
  };
}

/** Submitting the closing count: after an opening, or on its own (opening is optional). */
export function practiceClosing(
  entry: PracticeEntry | null,
  products: PracticeProduct[],
  quantities: Record<string, string>,
  now = new Date(),
): PracticeResult {
  if (entry?.status === "COMPLETED")
    return fail(
      "Closing stock has already been submitted. Use “Edit counts” to change it.",
    );
  const base: PracticeItem[] = entry
    ? entry.items
    : products.map((p) => ({
        ...p,
        opening: null,
        adjustment: 0,
        closing: null,
      }));
  if (base.length === 0)
    return fail("No products are assigned to this section yet.");
  if (!sameProducts(base, quantities))
    return fail("The product list has changed. Start a new practice count.");
  const errors: Record<string, string> = {};
  const items = base.map((item): PracticeItem => {
    const parsed = parseOptionalQuantity(quantities[item.productId]);
    const max = maxClosing(item.opening, item.adjustment);
    if (!parsed.ok) errors[item.productId] = parsed.error;
    else if (max !== null && parsed.value !== null && parsed.value > max)
      errors[item.productId] = `Cannot exceed available stock (${max})`;
    return { ...item, closing: parsed.ok ? parsed.value : null };
  });
  if (Object.keys(errors).length)
    return fail("Please correct the highlighted quantities.", errors);
  if (items.every((i) => i.closing === null)) return fail(NOTHING_COUNTED);
  return {
    ok: true,
    message: "Closing stock submitted (practice).",
    entry: {
      status: "COMPLETED",
      version: newVersion(entry?.version ?? null, now),
      openingAt: entry?.openingAt ?? null,
      closingAt: now.toISOString(),
      items,
    },
  };
}

/** Editing submitted counts (opening, and closing once submitted). */
export function practiceEdit(
  entry: PracticeEntry | null,
  input: {
    version: string;
    opening: Record<string, string>;
    closing?: Record<string, string>;
  },
  now = new Date(),
): PracticeResult {
  const STALE =
    "These practice counts changed since you opened them. Try again.";
  if (!entry) return fail("There is nothing to edit yet.");
  if (entry.version !== input.version) return fail(STALE);
  const withClosing = entry.status === "COMPLETED";
  if (
    withClosing !==
    (typeof input.closing === "object" && input.closing !== null)
  )
    return fail(STALE);
  const withOpening = entry.openingAt !== null;
  if (!withOpening && Object.keys(input.opening).length) return fail(STALE);
  const keys = [
    ...Object.keys(input.opening),
    ...Object.keys(input.closing ?? {}),
  ];
  if (!sameProducts(entry.items, Object.fromEntries(keys.map((k) => [k, ""]))))
    return fail(STALE);

  const errors: Record<string, string> = {};
  const items = entry.items.map((item): PracticeItem => {
    let opening = item.opening;
    if (withOpening) {
      const o = parseOptionalQuantity(input.opening[item.productId]);
      if (!o.ok) errors[`o-${item.productId}`] = o.error;
      else opening = o.value;
    }
    let closing = item.closing;
    if (withClosing) {
      const c = parseOptionalQuantity(input.closing![item.productId]);
      const max = maxClosing(opening, item.adjustment);
      if (!c.ok) errors[`c-${item.productId}`] = c.error;
      else if (max !== null && c.value !== null && c.value > max)
        errors[`c-${item.productId}`] =
          `Cannot exceed available stock (${max})`;
      else closing = c.value;
    }
    return { ...item, opening, closing };
  });
  if (Object.keys(errors).length)
    return fail("Please correct the highlighted quantities.", errors);
  if (withOpening && !withClosing && items.every((i) => i.opening === null))
    return fail(NOTHING_COUNTED);
  if (withClosing && items.every((i) => i.closing === null))
    return fail(NOTHING_COUNTED);
  const changed = items.some(
    (v, i) =>
      !sameQuantity(v.opening, entry.items[i].opening) ||
      !sameQuantity(v.closing, entry.items[i].closing),
  );
  if (!changed) return fail("Nothing changed.");
  return {
    ok: true,
    message: "Counts updated (practice).",
    entry: { ...entry, version: newVersion(entry.version, now), items },
  };
}

/** Reads a saved practice entry, discarding anything malformed. */
export function readPracticeEntry(raw: string | null): PracticeEntry | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as PracticeEntry;
    const num = (n: unknown) =>
      n === null || (typeof n === "number" && Number.isFinite(n) && n >= 0);
    if (
      (v.status === "OPENING_COMPLETED" || v.status === "COMPLETED") &&
      typeof v.version === "string" &&
      Array.isArray(v.items) &&
      v.items.every(
        (i) =>
          typeof i.productId === "string" &&
          typeof i.productName === "string" &&
          typeof i.unit === "string" &&
          num(i.opening) &&
          num(i.closing) &&
          typeof i.adjustment === "number",
      )
    ) {
      return v;
    }
  } catch {}
  return null;
}
