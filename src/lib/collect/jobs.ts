/**
 * Collection steps shared by Vercel Cron (/api/cron/[job]) and the CLI (npm run collect).
 * Each step stops on its own before `deadline` so it fits in a serverless time limit.
 */
import { sql } from "../db";
import { collectGeneric, collectMetaByKeyword, collectMetaForShop, refreshAdRollups } from "./ads";
import { budgetLeft } from "./apify";
import { scanShop } from "./shopify";
import { computeEstimates, updateTrafficRanks, updateTrustpilot } from "./enrich";
import { generateAlerts } from "./alerts";

const KEYWORDS_PER_DAY = Number(process.env.KEYWORDS_PER_DAY ?? 3);
const ADS_PER_KEYWORD = Number(process.env.ADS_PER_KEYWORD ?? 100);
const SCAN_LIMIT = Number(process.env.SCAN_LIMIT ?? 150);

type Step = (deadline: number) => Promise<unknown>;
const timeLeft = (deadline: number) => deadline - Date.now();

export const STEPS: Record<string, Step> = {
  "discover-ads": async (deadline) => {
    if (!process.env.APIFY_TOKEN) return { skipped: "APIFY_TOKEN not set" };
    const searches = await sql<{ id: number; platform: string; query: string; country: string }[]>`
      select * from ad_searches where enabled order by last_run nulls first limit ${KEYWORDS_PER_DAY}`;
    const out: Record<string, unknown> = {};
    for (const s of searches) {
      if (timeLeft(deadline) < 120_000) break;
      out[`${s.platform}:${s.query}`] = s.platform === "meta"
        ? await collectMetaByKeyword(s.query, s.country, ADS_PER_KEYWORD)
        : await collectGeneric(s.platform as "tiktok" | "google",
            { keyword: s.query, query: s.query, search: s.query, country: s.country, region: s.country }, ADS_PER_KEYWORD);
      await sql`update ad_searches set last_run = now() where id = ${s.id}`;
    }
    return { ...out, budgetLeft: (await budgetLeft()).toFixed(2) };
  },

  "tracked-ads": async (deadline) => {
    if (!process.env.APIFY_TOKEN) return { skipped: "APIFY_TOKEN not set" };
    const tracked = await sql<{ id: number; domain: string }[]>`
      select s.id, s.domain from tracked_shops t join shops s on s.id = t.shop_id
      order by (select max(last_seen) from ads a where a.shop_id = s.id) nulls first`;
    let saved = 0, done = 0;
    for (const s of tracked) {
      if (timeLeft(deadline) < 90_000) break;
      saved += (await collectMetaForShop(Number(s.id), s.domain, 60)).saved;
      done++;
    }
    return { shops: done, of: tracked.length, saved };
  },

  "scan-shops": async (deadline) => {
    const shops = await sql<{ id: number }[]>`
      select s.id from shops s left join tracked_shops t on t.shop_id = s.id
      where s.is_shopify is not false and (s.last_checked is null or s.last_checked < now() - interval '20 hours')
      order by (t.shop_id is not null) desc, s.last_checked nulls first limit ${SCAN_LIMIT}`;
    let ok = 0, failed = 0, products = 0;
    for (const s of shops) {
      if (timeLeft(deadline) < 25_000) break;
      const r = await scanShop(Number(s.id));
      if (r.ok) { ok++; products += r.products; } else failed++;
    }
    return { ok, failed, products, queued: shops.length };
  },

  traffic: async () => (new Date().getUTCDay() === 1 || process.env.FORCE_WEEKLY ? updateTrafficRanks() : { skipped: "runs on Mondays" }),
  trustpilot: async () => (new Date().getUTCDay() === 1 || process.env.FORCE_WEEKLY ? updateTrustpilot(40) : { skipped: "runs on Mondays" }),

  finalize: async () => {
    await refreshAdRollups();
    const est = await computeEstimates();
    const alerts = await generateAlerts();
    return { ...est, ...alerts };
  },
};

export const ORDER = ["discover-ads", "tracked-ads", "scan-shops", "traffic", "trustpilot", "finalize"];

export async function runStep(name: string, budgetMs: number) {
  const fn = STEPS[name];
  if (!fn) throw new Error(`unknown step ${name}`);
  const [run] = await sql<{ id: number }[]>`insert into collector_runs (job) values (${name}) returning id`;
  try {
    const stats = await fn(Date.now() + budgetMs);
    await sql`update collector_runs set finished_at = now(), ok = true, stats = ${sql.json((stats ?? {}) as never)} where id = ${run.id}`;
    return { ok: true, stats };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await sql`update collector_runs set finished_at = now(), ok = false, error = ${msg} where id = ${run.id}`;
    return { ok: false, error: msg };
  }
}
