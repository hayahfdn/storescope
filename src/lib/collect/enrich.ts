import { ORDERS_PER_REVIEW, REVIEW_COVERAGE } from "./reviews";
import { unzipSync, strFromU8 } from "fflate";
import { sql } from "../db";
import { getText, sleep } from "../http";
import { CRUX_VISITS, loadCruxRanks, trancoVisits } from "./signals";

/**
 * Traffic proxy: rank in the free Tranco top-1M list (updated daily, research-grade).
 * Lower rank = more traffic. Shops outside the top 1M get null.
 */
export async function updateTrafficRanks(force = false) {
  const due = await sql<{ id: number; domain: string; myshopify_domain: string | null }[]>`
    select id, domain, myshopify_domain from shops
    where ${force} or traffic_checked is null or traffic_checked < now() - interval '6 days'`;
  if (!due.length) return { skipped: "all shops checked this week" };
  const want = new Map(due.map((s) => [s.domain, Number(s.id)]));

  const res = await fetch("https://tranco-list.eu/top-1m.csv.zip", { signal: AbortSignal.timeout(120_000) });
  if (!res.ok) throw new Error(`Tranco HTTP ${res.status}`);
  const files = unzipSync(new Uint8Array(await res.arrayBuffer()));
  const entry = Object.keys(files).find((f) => f.endsWith(".csv"));
  if (!entry) throw new Error("Tranco csv missing");
  const text = strFromU8(files[entry]);
  const found = new Map<number, number>();
  for (const line of text.split("\n")) {
    const i = line.indexOf(",");
    if (i < 0) continue;
    const id = want.get(line.slice(i + 1).trim().replace(/^www\./, ""));
    if (id && !found.has(id)) found.set(id, Number(line.slice(0, i)));
  }

  let crux = new Map<string, number>();
  try { crux = await loadCruxRanks(); } catch { /* optional source */ }

  let cruxHits = 0;
  for (const s of due) {
    const rank = found.get(Number(s.id)) ?? null;
    const c = crux.get(s.domain) ?? null;
    if (c) cruxHits++;
    await sql`update shops set traffic_rank = ${rank}, crux_rank = ${c}, traffic_checked = now() where id = ${s.id}`;
    await sql`
      insert into shop_snapshots (shop_id, traffic_rank, crux_rank) values (${s.id}, ${rank}, ${c})
      on conflict (shop_id, day) do update set traffic_rank = excluded.traffic_rank, crux_rank = excluded.crux_rank`;
  }
  return { shops: due.length, tranco: found.size, crux: cruxHits };
}

/** Public Trustpilot rating from the review page's structured data. */
export async function updateTrustpilot(limit = 40) {
  const shops = await sql<{ id: number; domain: string }[]>`
    select s.id, s.domain from shops s left join tracked_shops t on t.shop_id = s.id
    where s.is_shopify and (s.trustpilot_checked is null or s.trustpilot_checked < now() - interval '6 days')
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
      await sql`update shops set trustpilot_checked = now() where id = ${s.id}`;
    } catch { /* ignore one shop failing */ }
    await sleep(1500);
  }
  return { checked: shops.length, rated: ok };
}

/**
 * Revenue estimate. Every tool in this space estimates; this one blends two independent free signals:
 *
 *  1. Traffic: Tranco rank (visits ≈ 4e10 / rank) or the Chrome UX Report bucket, × 1.6% conversion.
 *  2. Stock activity: each day a product's stock or data changes is counted as at least one order
 *     (×1.6 to cover days with several orders), scaled to 30 days.
 *  3. Reviews: new reviews on the best sellers × ~40 orders per review, scaled up for the products not checked.
 *
 * When several exist we take their geometric mean; otherwise whichever exists; with neither we fall back
 * to an ads-based guess. AOV = average price × 1.35 items per order. `estimate_basis` records which was used.
 * Shop revenue is split across products by stock activity, best-seller rank and ads.
 */
export async function computeEstimates() {
  // Product activity over the last 30 days, from daily snapshots.
  await sql`
    update products p set activity_30d = x.n from (
      select product_id, count(*) filter (where changed)::int n from product_snapshots
      where day > current_date - 30 group by product_id
    ) x where x.product_id = p.id`;

  // New reviews per product: growth between the first and last review count seen in the last 45 days,
  // scaled to 30 days. Needs two readings at least 5 days apart.
  await sql`
    update products p set reviews_30d = x.n from (
      select product_id,
        round(greatest(0, max(review_count) filter (where day = last_day) - max(review_count) filter (where day = first_day))
          * 30.0 / greatest(max(last_day - first_day), 1))::int n
      from (select product_id, day, review_count,
              min(day) over (partition by product_id) first_day, max(day) over (partition by product_id) last_day
            from product_snapshots where review_count is not null and day > current_date - 45) t
      group by product_id having max(last_day - first_day) >= 5
    ) x where x.product_id = p.id`;
  await sql`
    update shops s set reviews_30d = x.n from (
      select shop_id, sum(reviews_30d)::int n from products where reviews_30d is not null group by 1
    ) x where x.shop_id = s.id`;

  const shops = await sql<{
    id: number; traffic_rank: number | null; crux_rank: number | null; active_ads: number; avg_price: string | null;
    activity: number; tracked_days: number; reviews_30d: number | null;
  }[]>`
    select s.id, s.traffic_rank, s.crux_rank, s.active_ads, s.avg_price, s.reviews_30d,
      coalesce((select sum(activity_30d) from products p where p.shop_id = s.id), 0)::int activity,
      coalesce((select count(distinct day) from product_snapshots ps join products p on p.id = ps.product_id
        where p.shop_id = s.id and ps.day > current_date - 30), 0)::int tracked_days
    from shops s where product_count > 0`;

  for (const s of shops) {
    const visits = s.traffic_rank ? trancoVisits(s.traffic_rank) : s.crux_rank ? CRUX_VISITS[s.crux_rank] ?? null : null;
    const trafficOrders = visits ? visits * 0.016 : null;
    // Need at least 3 days of history (2 comparisons) before stock activity means anything.
    const stockOrders = s.tracked_days >= 3 ? (s.activity * 1.6 * 30) / Math.max(1, s.tracked_days - 1) : null;
    const reviewOrders = s.reviews_30d != null ? (s.reviews_30d * ORDERS_PER_REVIEW) / REVIEW_COVERAGE : null;
    const signals: [string, number][] = [];
    if (trafficOrders) signals.push(["traffic", trafficOrders]);
    if (stockOrders != null) signals.push(["stock", Math.max(stockOrders, 1)]);
    if (reviewOrders) signals.push(["reviews", reviewOrders]);
    let orders: number, basis: string;
    if (signals.length) {
      orders = Math.exp(signals.reduce((a, [, v]) => a + Math.log(v), 0) / signals.length);
      basis = signals.map(([k]) => k).join("+");
    } else { orders = (800 + 250 * (s.active_ads ?? 0)) * 0.016; basis = "ads"; }
    const aov = Math.max(Number(s.avg_price ?? 35), 8) * 1.35;
    const revenue = Math.round(orders * aov);
    const shownVisits = visits ?? Math.round(orders / 0.016);
    await sql`update shops set est_monthly_revenue = ${revenue}, est_monthly_orders = ${Math.round(orders)},
      est_monthly_visits = ${Math.round(shownVisits)}, estimate_basis = ${basis},
      sales_activity = ${s.activity} where id = ${s.id}`;
    await sql`
      insert into shop_snapshots (shop_id, est_monthly_revenue, active_ads, sales_activity) values (${s.id}, ${revenue}, ${s.active_ads}, ${s.activity})
      on conflict (shop_id, day) do update set est_monthly_revenue = excluded.est_monthly_revenue,
        active_ads = excluded.active_ads, sales_activity = excluded.sales_activity`;

    const products = await sql<{ id: string; best_seller_rank: number | null; ad_count: number; price: string | null; activity_30d: number | null; reviews_30d: number | null }[]>`
      select id, best_seller_rank, ad_count, price, activity_30d, reviews_30d from products where shop_id = ${s.id} and available`;
    const weights = products.map((p) => {
      const r = p.best_seller_rank ?? 60;
      const act = s.activity > 0 ? 1 + (p.activity_30d ?? 0) * 2 : 1;
      const rev = s.reviews_30d ? 1 + (p.reviews_30d ?? 0) / Math.max(s.reviews_30d, 1) * 4 : 1;
      return (1 / Math.pow(r, 0.9)) * (1 + Math.min(p.ad_count, 20) * 0.15) * act * rev;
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
