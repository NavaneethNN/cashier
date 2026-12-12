import { test } from "node:test";
import assert from "node:assert/strict";
import { drizzle } from "drizzle-orm/pg-proxy";
import { unassignStatement } from "../src/lib/unassign-product";

const kitchen = "22222222-2222-4222-8222-222222222222";
const puff = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

/** A database that records the SQL it is sent and answers with `rows`. */
function recordingDb(rows: unknown[][]) {
  const sent: { sql: string; params: unknown[] }[] = [];
  const db = drizzle(async (sql, params) => {
    sent.push({ sql, params });
    return { rows };
  });
  return { db, sent };
}

test("removing a product updates section_products without a FROM join on it", async () => {
  const { db, sent } = recordingDb([[3, "Veg Puff", "Kitchen"]]);
  const [row] = await unassignStatement(db, kitchen, puff);

  assert.deepEqual(row, { displayOrder: 3, product: "Veg Puff", section: "Kitchen" });
  assert.equal(sent.length, 1);
  const { sql, params } = sent[0];
  // Postgres rejects an UPDATE ... FROM whose JOIN ... ON refers to the
  // updated table (42P01); the names must come from subqueries instead.
  assert.match(sql, /^update "section_products" set "is_active" = \$1, "updated_at" = \$2 where /);
  assert.doesNotMatch(sql, /join/i);
  assert.match(sql, /returning .*\(select p\.product_name from products p where p\.id = section_products\.product_id\)/);
  assert.match(sql, /\(select s\.name from sections s where s\.id = section_products\.section_id\)/);
  assert.deepEqual(params.slice(2), [kitchen, puff, true]);
});

test("removing a product that is not in the section returns no row", async () => {
  const { db } = recordingDb([]);
  assert.deepEqual(await unassignStatement(db, kitchen, puff), []);
});
