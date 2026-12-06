import "server-only";
import { sql } from "drizzle-orm";

/**
 * Drizzle expands JS arrays in `sql` templates into parameter lists, so bulk
 * updates pass a Postgres array literal as ONE parameter instead. Only call
 * with values that are already validated (UUIDs, numeric strings).
 */
export function pgArray(values: readonly string[], type: "uuid" | "numeric" | "int") {
  return sql`${`{${values.join(",")}}`}::${sql.raw(type)}[]`;
}
