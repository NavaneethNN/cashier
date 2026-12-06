/**
 * Applies the staff's counting order: listed products first in that order,
 * then any others (e.g. newly assigned) in their existing (admin) order.
 */
export function applyCountOrder<T extends { productId: string }>(rows: readonly T[], order: readonly string[]): T[] {
  if (order.length === 0) return [...rows];
  const rank = new Map(order.map((id, i) => [id, i]));
  return rows
    .map((row, i) => ({ row, i, r: rank.get(row.productId) }))
    .sort((a, b) => (a.r ?? Infinity) - (b.r ?? Infinity) || a.i - b.i)
    .map((x) => x.row);
}
