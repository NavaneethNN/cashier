import { sql } from "drizzle-orm";
import { connection } from "next/server";
import { db } from "@kg/db";

/** Liveness + database connectivity check (no data exposed). */
export async function GET() {
  await connection(); // always check at request time, never at build time
  try {
    await db.execute(sql`select 1`);
    return Response.json({ status: "ok", database: "connected" }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[health] database check failed", error);
    return Response.json({ status: "error", database: "disconnected" }, { status: 503 });
  }
}
