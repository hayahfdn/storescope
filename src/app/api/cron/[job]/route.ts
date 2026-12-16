import { runStep, STEPS } from "@/lib/collect/jobs";

export const maxDuration = 300;

/** Called by Vercel Cron (see vercel.json). Vercel sends `Authorization: Bearer $CRON_SECRET`. */
export async function GET(req: Request, ctx: RouteContext<"/api/cron/[job]">) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`)
    return Response.json({ error: "unauthorized" }, { status: 401 });
  const { job } = await ctx.params;
  if (!STEPS[job]) return Response.json({ error: "unknown job" }, { status: 404 });
  console.log(`[cron] ${job} start`);
  const result = await runStep(job, 270_000);
  console.log(`[cron] ${job} ${result.ok ? "ok" : "failed"}`, JSON.stringify(result).slice(0, 2000));
  return Response.json(result, { status: result.ok ? 200 : 500 });
}
