/**
 * Daily collection job. Run by GitHub Actions (free) once a day:  npm run collect
 * Each step is independent; a failure in one does not stop the rest.
 *
 * Steps: discover ads by keyword → refresh tracked shops' ads → scan Shopify catalogs →
 *        traffic ranks (weekly) → Trustpilot (weekly) → ad rollups → estimates → alerts
 */
import { sql } from "../src/lib/db";
import { collectGeneric, collectMetaByKeyword, collectMetaForShop, refreshAdRollups } from "../src/lib/collect/ads";
import { scanShop } from "../src/lib/collect/shopify";
import { computeEstimates, updateTrafficRanks, updateTrustpilot } from "../src/lib/collect/enrich";
import { generateAlerts } from "../src/lib/collect/alerts";
import { budgetLeft } from "../src/lib/collect/apify";

const SCAN_LIMIT = Number(process.env.SCAN_LIMIT ?? 150);
const KEYWORDS_PER_DAY = Number(process.env.KEYWORDS_PER_DAY ?? 3);
const ADS_PER_KEYWORD = Number(process.env.ADS_PER_KEYWORD ?? 100);
const only = process.argv.slice(2);

async function step(name: string, fn: () => Promise<unknown>) {
  if (only.length && !only.includes(name)) return;
  const [run] = await sql<{ id: number }[]>`insert into collector_runs (job) values (${name}) returning id`;
  const t = Date.now();
  try {
    const stats = await fn();
    await sql`update collector_runs set finished_at = now(), ok = true, stats = ${sql.json((stats ?? {}) as never)} where id = ${run.id}`;
    console.log(`✓ ${name} (${((Date.now() - t) / 1000).toFixed(0)}s)`, JSON.stringify(stats));
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await sql`update collector_runs set finished_at = now(), ok = false, error = ${msg} where id = ${run.id}`;
    console.error(`✗ ${name}: ${msg}`);
  }
}

async function main() {
  const hasApify = Boolean(process.env.APIFY_TOKEN);
  const weekly = new Date().getUTCDay() === 1 || only.length > 0;

  if (hasApify) {
    await step("discover-ads", async () => {
      const searches = await sql<{ id: number; platform: string; query: string; country: string }[]>`
        select * from ad_searches where enabled order by last_run nulls first limit ${KEYWORDS_PER_DAY}`;
      const out: Record<string, unknown> = {};
      for (const s of searches) {
        if (s.platform === "meta") out[s.query] = await collectMetaByKeyword(s.query, s.country, ADS_PER_KEYWORD);
        else out[`${s.platform}:${s.query}`] = await collectGeneric(s.platform as "tiktok" | "google",
          { keyword: s.query, query: s.query, search: s.query, country: s.country, region: s.country }, ADS_PER_KEYWORD);
        await sql`update ad_searches set last_run = now() where id = ${s.id}`;
      }
      return { ...out, budgetLeft: (await budgetLeft()).toFixed(2) };
    });
    await step("tracked-ads", async () => {
      const tracked = await sql<{ id: number; domain: string }[]>`
        select s.id, s.domain from tracked_shops t join shops s on s.id = t.shop_id order by t.added_at`;
      let saved = 0;
      for (const s of tracked) saved += (await collectMetaForShop(Number(s.id), s.domain, 60)).saved;
      return { shops: tracked.length, saved };
    });
  }

  await step("scan-shops", async () => {
    const shops = await sql<{ id: number }[]>`
      select s.id from shops s left join tracked_shops t on t.shop_id = s.id
      where s.is_shopify is not false
      order by (t.shop_id is not null) desc, s.last_checked nulls first limit ${SCAN_LIMIT}`;
    let ok = 0, failed = 0, products = 0;
    for (const s of shops) {
      const r = await scanShop(Number(s.id));
      if (r.ok) { ok++; products += r.products; } else failed++;
    }
    return { ok, failed, products };
  });
  if (weekly) await step("traffic", updateTrafficRanks);
  if (weekly) await step("trustpilot", () => updateTrustpilot(40));
  await step("rollups", refreshAdRollups);
  await step("estimates", computeEstimates);
  await step("alerts", generateAlerts);
  await sql.end();
}
main().catch((e) => { console.error(e); process.exit(1); });
