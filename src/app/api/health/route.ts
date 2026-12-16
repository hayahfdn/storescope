import { connection } from "next/server";
import { sql } from "@/lib/db";

/** Public health check: last run of each collection step (no store data). */
export async function GET() {
  await connection();
  const runs = await sql`
    select distinct on (job) job, started_at, finished_at, ok, left(error, 300) error
    from collector_runs order by job, started_at desc`;
  return Response.json({ ok: true, runs });
}
