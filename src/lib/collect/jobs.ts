/**
 * Collection steps shared by Vercel Cron (/api/cron/[job]) and the CLI (npm run collect).
 * Each step stops on its own before `deadline` so it fits in a serverless time limit.
 */
import { recordAdEvents } from "./events";
import { sql } from "../db";
import { collectMetaByKeyword, collectMetaForShop, collectPlatform, refreshAdRollups, type Platform } from "./ads";
import { budgetLeft } from "./apify";
import { scanShop } from "./shopify";
import { computeEstimates, updateTrafficRanks, updateTrustpilot } from "./enrich";
import { generateAlerts } from "./alerts";

const KEYWORDS_PER_DAY = Number(process.env.KEYWORDS_PER_DAY ?? 3);
const ADS_PER_KEYWORD = Number(process.env.ADS_PER_KEYWORD ?? 60);
const EXTRA_ADS = Number(process.env.EXTRA_ADS_PER_SEARCH ?? 20); // per non-Meta search
const PAID_EXTRAS: Exclude<Platform, "meta">[] = ["tiktok", "linkedin"]; // rotated, one per day, for keyword discovery
const TRACK_EXTRAS: Exclude<Platform, "meta">[] = ["google", "tiktok", "snap", "pinterest", "linkedin"];
const SCAN_LIMIT = Number(process.env.SCAN_LIMIT ?? 150);

type Step = (deadline: number) => Promise<unknown>;
const timeLeft = (deadline: number) => deadline - Date.now();

export const STEPS: Record<string, Step> = {
  "discover-ads": async (deadline) => {
    if (!process.env.APIFY_TOKEN) return { skipped: "APIFY_TOKEN not set" };
    const searches = await sql<{ id: number; platform: string; query: string; country: string }[]>`
      select * from ad_searches where enabled order by last_run nulls first limit ${KEYWORDS_PER_DAY}`;
    const out: Record<string, unknown> = {};
    const day = Math.floor(Date.now() / 864e5);
    const extra = PAID_EXTRAS[day % PAID_EXTRAS.length];
    for (const [i, s] of searches.entries()) {
      if (timeLeft(deadline) < 120_000) break;
      const tryRun = async (label: string, fn: () => Promise<unknown>) => {
        try { out[label] = await fn(); } catch (e) { out[label] = { error: e instanceof Error ? e.message.slice(0, 160) : String(e) }; }
      };
      if (s.platform === "meta") {
        await tryRun(`meta:${s.query}`, () => collectMetaByKeyword(s.query, s.country, ADS_PER_KEYWORD));
        // Free: Snap's official library. Paid extras rotate daily and only run for the first keyword to protect the budget.
        if (timeLeft(deadline) > 60_000) await tryRun(`snap:${s.query}`, () => collectPlatform("snap", s.query, { max: EXTRA_ADS }));
        if (i === 0 && timeLeft(deadline) > 90_000) await tryRun(`${extra}:${s.query}`, () => collectPlatform(extra, s.query, { country: s.country, max: EXTRA_ADS }));
      } else {
        await tryRun(`${s.platform}:${s.query}`, () => collectPlatform(s.platform as Exclude<Platform, "meta">, s.query, { country: s.country, max: EXTRA_ADS * 2 }));
      }
      await sql`update ad_searches set last_run = now() where id = ${s.id}`;
    }
    return { ...out, budgetLeft: (await budgetLeft()).toFixed(2) };
  },

  "tracked-ads": async (deadline) => {
    if (!process.env.APIFY_TOKEN) return { skipped: "APIFY_TOKEN not set" };
    const tracked = await sql<{ id: number; domain: string; name: string | null; extras_checked: Date | null }[]>`
      select s.id, s.domain, s.name, t.extras_checked from tracked_shops t join shops s on s.id = t.shop_id
      order by (select max(last_seen) from ads a where a.shop_id = s.id) nulls first`;
    let saved = 0, done = 0, extras = 0;
    for (const s of tracked) {
      if (timeLeft(deadline) < 90_000) break;
      try { saved += (await collectMetaForShop(Number(s.id), s.domain, 60)).saved; } catch { /* keep going */ }
      done++;
    }
    // Other libraries: once a week per tracked brand (keeps paid lookups to a few cents per brand per month).
    for (const s of tracked) {
      if (s.extras_checked && Date.now() - new Date(s.extras_checked).getTime() < 6.5 * 864e5) continue;
      if (timeLeft(deadline) < 100_000) break;
      const brand = (s.name ?? s.domain.split(".")[0]).trim();
      for (const platform of TRACK_EXTRAS) {
        if (timeLeft(deadline) < 60_000) break;
        try {
          const r = await collectPlatform(platform, platform === "google" ? s.domain : brand, { max: EXTRA_ADS, shopId: Number(s.id), match: { domain: s.domain, brand } });
          saved += r.saved;
        } catch { /* one library failing shouldn't stop the rest */ }
      }
      await sql`update tracked_shops set extras_checked = now() where shop_id = ${s.id}`;
      extras++;
    }
    return { shops: done, of: tracked.length, saved, otherLibraries: extras };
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

  // Both only touch shops not checked in the last 6 days, so new shops get data the next day.
  traffic: async () => updateTrafficRanks(!!process.env.FORCE_WEEKLY),
  trustpilot: async () => updateTrustpilot(40),

  finalize: async () => {
    await refreshAdRollups();
    const est = await computeEstimates();
    const alerts = await generateAlerts();
    const events = await recordAdEvents();
    return { ...est, ...alerts, events };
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
