import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync, existsSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sql } from "../db";
import { getText, sleep } from "../http";

/**
 * Traffic proxy: rank in the free Tranco top-1M list (updated daily, research-grade).
 * Lower rank = more traffic. Shops outside the top 1M get null.
 */
export async function updateTrafficRanks() {
  const dir = mkdtempSync(join(tmpdir(), "tranco-"));
  const zip = join(dir, "top-1m.csv.zip");
  const res = await fetch("https://tranco-list.eu/top-1m.csv.zip", { signal: AbortSignal.timeout(120_000) });
  if (!res.ok) throw new Error(`Tranco HTTP ${res.status}`);
  writeFileSync(zip, Buffer.from(await res.arrayBuffer()));
  execFileSync("unzip", ["-o", "-q", zip, "-d", dir]);
  const csv = join(dir, "top-1m.csv");
  if (!existsSync(csv)) throw new Error("Tranco csv missing");
  const shops = await sql<{ id: number; domain: string }[]>`select id, domain from shops`;
  const want = new Map(shops.map((s) => [s.domain, Number(s.id)]));
  const found = new Map<number, number>();
  for (const line of readFileSync(csv, "utf8").split("\n")) {
    const i = line.indexOf(",");
    if (i < 0) continue;
    const domain = line.slice(i + 1).trim().replace(/^www\./, "");
    const id = want.get(domain);
    if (id && !found.has(id)) found.set(id, Number(line.slice(0, i)));
  }
  for (const s of shops) {
    const rank = found.get(Number(s.id)) ?? null;
    await sql`update shops set traffic_rank = ${rank} where id = ${s.id}`;
    await sql`
      insert into shop_snapshots (shop_id, traffic_rank) values (${s.id}, ${rank})
      on conflict (shop_id, day) do update set traffic_rank = excluded.traffic_rank`;
  }
  return { shops: shops.length, ranked: found.size };
}

/** Public Trustpilot rating from the review page's structured data. */
export async function updateTrustpilot(limit = 40) {
  const shops = await sql<{ id: number; domain: string }[]>`
    select s.id, s.domain from shops s left join tracked_shops t on t.shop_id = s.id
    where s.is_shopify
    order by (t.shop_id is not null) desc, s.active_ads desc nulls last limit ${limit}`;
  let ok = 0;
  for (const s of shops) {
    try {
      const r = await getText(`https://www.trustpilot.com/review/${s.domain}`);
      if (r.status === 200) {
        const rating = r.text.match(/"ratingValue"\s*:\s*"?([\d.]+)/)?.[1];
        const count = r.text.match(/"reviewCount"\s*:\s*"?(\d+)/)?.[1];
        if (rating) {
          await sql`update shops set trustpilot_rating = ${Number(rating)}, trustpilot_reviews = ${count ? Number(count) : null} where id = ${s.id}`;
          ok++;
        }
      }
    } catch { /* ignore one shop failing */ }
    await sleep(1500);
  }
  return { checked: shops.length, rated: ok };
}

/**
 * Revenue estimate (clearly an estimate, like every tool in this space):
 *   visits/month  ≈ 1.2e9 / trafficRank  (shops outside top 1M: 800 + 250 per active ad)
 *   orders        ≈ visits × 1.6% conversion
 *   revenue       ≈ orders × AOV (avg price × 1.35 items per order)
 * Shop revenue is split across products with a Zipf curve over best-seller rank, boosted by ads.
 */
export async function computeEstimates() {
  const shops = await sql<{ id: number; traffic_rank: number | null; active_ads: number; avg_price: string | null }[]>`
    select id, traffic_rank, active_ads, avg_price from shops where product_count > 0`;
  for (const s of shops) {
    const visits = s.traffic_rank ? 1.2e9 / s.traffic_rank : 800 + 250 * (s.active_ads ?? 0);
    const aov = Math.max(Number(s.avg_price ?? 35), 8) * 1.35;
    const revenue = Math.round(visits * 0.016 * aov);
    await sql`update shops set est_monthly_revenue = ${revenue} where id = ${s.id}`;
    await sql`
      insert into shop_snapshots (shop_id, est_monthly_revenue, active_ads) values (${s.id}, ${revenue}, ${s.active_ads})
      on conflict (shop_id, day) do update set est_monthly_revenue = excluded.est_monthly_revenue, active_ads = excluded.active_ads`;

    const products = await sql<{ id: string; best_seller_rank: number | null; ad_count: number; price: string | null }[]>`
      select id, best_seller_rank, ad_count, price from products where shop_id = ${s.id} and available`;
    const weights = products.map((p) => {
      const r = p.best_seller_rank ?? 60;
      return (1 / Math.pow(r, 0.9)) * (1 + Math.min(p.ad_count, 20) * 0.15);
    });
    const total = weights.reduce((a, b) => a + b, 0) || 1;
    for (let i = 0; i < products.length; i++) {
      const p = products[i];
      const rev = Math.round((revenue * weights[i]) / total);
      const price = Number(p.price ?? 0);
      await sql`update products set est_monthly_revenue = ${rev},
        est_monthly_units = ${price > 0 ? Math.round(rev / price) : null} where id = ${p.id}`;
    }
  }
  // Growth score: change in traffic, ads and catalog over ~30 days (0-100, 50 = flat).
  await sql`
    with base as (
      select distinct on (shop_id) shop_id, traffic_rank, active_ads, product_count
      from shop_snapshots where day <= current_date - 25 order by shop_id, day desc
    )
    update shops s set growth_score = least(100, greatest(0, 50
      + coalesce(case when b.traffic_rank > 0 and s.traffic_rank > 0
          then 25 * ln(b.traffic_rank::numeric / s.traffic_rank) end, 0)
      + coalesce(10 * ln((s.active_ads + 1)::numeric / (coalesce(b.active_ads, 0) + 1)), 0)
      + coalesce(least(15, (s.product_count - b.product_count) * 0.5), 0)))
    from base b where b.shop_id = s.id`;
  await sql`update shops set growth_score = least(100, 50 + least(active_ads, 50)) where growth_score is null and product_count > 0`;
  return { shops: shops.length };
}
