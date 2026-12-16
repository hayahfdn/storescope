import { connection } from "next/server";
import { apifyStatus } from "@/lib/collect/apify";
import { sql } from "@/lib/db";

/** Public health check: last run of each collection step with its counters. */
export async function GET() {
  await connection();
  const runs = await sql`
    select distinct on (job) job, started_at, finished_at, ok, left(error, 300) error, stats
    from collector_runs order by job, started_at desc`;
  return Response.json({ ok: true, apify: await apifyStatus(), runs });
}
