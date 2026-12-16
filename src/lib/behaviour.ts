import { connection } from "next/server";
import { sql } from "./db";
import type { Row } from "./queries";

/** What each detected app says about how a store markets itself. */
export const APP_CATEGORY: Record<string, string> = {
  Klaviyo: "Email & SMS", Omnisend: "Email & SMS", Privy: "Email & SMS", Attentive: "Email & SMS", Postscript: "Email & SMS",
  "Judge.me": "Reviews", Loox: "Reviews", Yotpo: "Reviews", Okendo: "Reviews", Stamped: "Reviews", Junip: "Reviews",
  "Reviews.io": "Reviews", "Trustpilot widget": "Reviews",
  Recharge: "Subscriptions", Skio: "Subscriptions", "Stay AI": "Subscriptions", "Seal Subscriptions": "Subscriptions",
  "Smile.io": "Loyalty", LoyaltyLion: "Loyalty", Growave: "Loyalty", "Swym Wishlist": "Loyalty",
  Rebuy: "Upsells & bundles", AfterSell: "Upsells & bundles", ReConvert: "Upsells & bundles", "Kaching Bundles": "Upsells & bundles", Bold: "Upsells & bundles",
  PageFly: "Landing pages", GemPages: "Landing pages", Shogun: "Landing pages", "Zipify Pages": "Landing pages", Replo: "Landing pages",
  Afterpay: "Buy now, pay later", Klarna: "Buy now, pay later", Sezzle: "Buy now, pay later", "Shop Pay Installments": "Buy now, pay later",
  Intelligems: "Price testing", "Triple Whale": "Attribution", Elevar: "Attribution", Northbeam: "Attribution",
  Hotjar: "CRO analytics", "Microsoft Clarity": "CRO analytics", "Lucky Orange": "CRO analytics",
  Gorgias: "Support", Tidio: "Support", Zendesk: "Support", Intercom: "Support",
  Weglot: "Translation", Langify: "Translation", Route: "Shipping protection", Vitals: "All-in-one",
  Searchanise: "Search", "Boost Commerce": "Search", Algolia: "Search",
};
const PIXEL_CHANNEL: Record<string, string> = {
  "Meta Pixel": "meta", "TikTok Pixel": "tiktok", "Google Ads": "google", "Pinterest Tag": "pinterest",
  "Snapchat Pixel": "snap", "Microsoft Ads": "microsoft", "Reddit Pixel": "reddit", "Twitter/X Pixel": "x",
};

const median = (xs: number[]) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b), m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

export async function shopBehaviour(shopId: number) {
  await connection();
  const [shop] = await sql<Row[]>`select * from shops where id = ${shopId}`;
  if (!shop) return null;

  // Launch cadence from each product's own creation date, so it has history from the first scan.
  const launches = await sql<{ month: string; n: number }[]>`
    select to_char(date_trunc('month', coalesce(published_at, created_at)), 'YYYY-MM') as month, count(*)::int n
    from products where shop_id = ${shopId} and coalesce(published_at, created_at) > date_trunc('month', now()) - interval '11 months'
    group by 1 order by 1`;
  const launchDates = (await sql<{ d: Date }[]>`
    select coalesce(published_at, created_at) d from products where shop_id = ${shopId} and coalesce(published_at, created_at) is not null
    order by 1 desc limit 200`).map((r) => new Date(r.d).getTime());
  const gaps = launchDates.slice(0, -1).map((t, i) => (t - launchDates[i + 1]) / 864e5).filter((g) => g >= 0);
  const months: { month: string; n: number }[] = [];
  for (let i = 11; i >= 0; i--) {
    const d = new Date(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() - i);
    const key = d.toISOString().slice(0, 7);
    months.push({ month: key, n: launches.find((l) => l.month === key)?.n ?? 0 });
  }
  const last90 = launchDates.filter((t) => t > Date.now() - 90 * 864e5).length;

  // Pricing strategy from the live catalog.
  const prices = await sql<{ price: string; cmp: string | null }[]>`
    select price, compare_at_price cmp from products where shop_id = ${shopId} and available and price > 0`;
  const ps = prices.map((p) => Number(p.price));
  const onSale = prices.filter((p) => p.cmp && Number(p.cmp) > Number(p.price));
  const discounts = onSale.map((p) => 1 - Number(p.price) / Number(p.cmp));
  const charm = ps.filter((p) => /\.(9[0-9]|95)$/.test(p.toFixed(2)) || /9$/.test(String(Math.round(p)))).length;
  const buckets = [[0, 20], [20, 40], [40, 75], [75, 150], [150, Infinity]].map(([lo, hi]) => ({
    label: hi === Infinity ? `${lo}+` : `${lo}–${hi}`, n: ps.filter((p) => p >= lo && p < hi).length,
  }));
  const med = median(ps);
  const saleShare = prices.length ? onSale.length / prices.length : 0;

  const promo = await sql<{ day: string; share: number }[]>`
    select day::text, on_sale_share::float share from shop_snapshots
    where shop_id = ${shopId} and on_sale_share is not null order by day desc limit 90`;

  // Ad habits.
  const [ad] = await sql<Row[]>`
    select count(*)::int total, count(*) filter (where is_active)::int active,
      count(*) filter (where start_date > current_date - 28)::int last28,
      percentile_cont(0.5) within group (order by (coalesce(end_date, current_date) - start_date)) filter (where not is_active and start_date is not null) median_life,
      count(*) filter (where not is_active and start_date is not null and coalesce(end_date, current_date) - start_date <= 7)::int quick_kills,
      count(*) filter (where not is_active and start_date is not null)::int stopped,
      count(*) filter (where is_active and start_date <= current_date - 30)::int evergreen
    from ads where shop_id = ${shopId}`;
  const adWeeks = await sql<{ week: string; n: number }[]>`
    select to_char(date_trunc('week', start_date), 'YYYY-MM-DD') as week, count(*)::int n from ads
    where shop_id = ${shopId} and start_date > current_date - 84 group by 1 order by 1`;
  const weeks: { week: string; n: number }[] = [];
  for (let i = 11; i >= 0; i--) {
    const d = new Date(Date.now() - i * 7 * 864e5); const day = (d.getUTCDay() + 6) % 7; d.setUTCDate(d.getUTCDate() - day);
    const key = d.toISOString().slice(0, 10);
    weeks.push({ week: key, n: adWeeks.find((w) => w.week === key)?.n ?? 0 });
  }
  const mix = await sql<{ k: string; n: number }[]>`
    select coalesce(media_type, 'unknown') k, count(*)::int n from ads where shop_id = ${shopId} group by 1 order by 2 desc`;
  const platforms = await sql<{ k: string; n: number }[]>`
    select platform k, count(*)::int n from ads where shop_id = ${shopId} group by 1 order by 2 desc`;
  const ctas = await sql<{ k: string; n: number }[]>`
    select cta k, count(*)::int n from ads where shop_id = ${shopId} and cta is not null group by 1 order by 2 desc limit 5`;
  const countries = await sql<{ k: string; n: number }[]>`
    select c k, count(*)::int n from ads, unnest(countries) c where shop_id = ${shopId} group by 1 order by 2 desc limit 8`;
  const weekday = await sql<{ d: number; n: number }[]>`
    select extract(isodow from start_date)::int as d, count(*)::int n from ads where shop_id = ${shopId} and start_date is not null group by 1`;
  const hooks = await sql<{ body: string }[]>`
    select body from ads where shop_id = ${shopId} and body is not null order by variants desc, start_date asc limit 60`;
  const offerWords = (() => {
    const re = /(\d{1,2}% off|free shipping|bogo|buy \d+ get \d+|limited|sale|bundle|gift|guarantee|today only|last chance)/gi;
    const counts = new Map<string, number>();
    for (const h of hooks) for (const m of h.body.matchAll(re)) { const k = m[1].toLowerCase(); counts.set(k, (counts.get(k) ?? 0) + 1); }
    return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6);
  })();

  // Marketing stack.
  const stack = new Map<string, string[]>();
  for (const a of (shop.apps ?? []) as string[]) {
    const c = APP_CATEGORY[a] ?? "Other";
    stack.set(c, [...(stack.get(c) ?? []), a]);
  }
  const pixels = ((shop.tech ?? []) as string[]).filter((t) => PIXEL_CHANNEL[t]);
  const advertisedOn = new Set(platforms.map((p) => p.k));
  const pixelsNoAds = pixels.filter((p) => !advertisedOn.has(PIXEL_CHANNEL[p]));

  const events = await sql<Row[]>`select * from store_events where shop_id = ${shopId} order by day desc, id desc limit 60`;

  // Plain-language read of the store's behaviour.
  const insights: string[] = [];
  const perMonth = last90 / 3;
  if (launchDates.length) {
    insights.push(perMonth >= 8 ? `Launches constantly: about ${Math.round(perMonth)} new products a month (product testing).`
      : perMonth >= 2 ? `Steady launches: about ${Math.round(perMonth)} new products a month.`
      : perMonth > 0 ? `Launches rarely: ${last90} new product${last90 > 1 ? "s" : ""} in the last 90 days.`
      : `No launches in 90 days; focused on a fixed catalog.`);
  }
  if (prices.length) {
    insights.push(saleShare >= 0.6 ? `Always-on discounting: ${Math.round(saleShare * 100)}% of products show a compare-at price (avg ${Math.round((discounts.reduce((a, b) => a + b, 0) / Math.max(discounts.length, 1)) * 100)}% off).`
      : saleShare >= 0.2 ? `Selective discounts on ${Math.round(saleShare * 100)}% of products.`
      : `Mostly full-price: only ${Math.round(saleShare * 100)}% of products discounted.`);
    if (med != null) insights.push(`${med >= 100 ? "Premium" : med >= 40 ? "Mid-market" : "Budget / impulse"} pricing, median ${med.toFixed(0)} ${shop.currency ?? ""}${ps.length && charm / ps.length > 0.6 ? ", with charm prices (…99 / …95)" : ""}.`.replace(" ,", ","));
  }
  if (ad.total) {
    const killRate = ad.stopped ? ad.quick_kills / ad.stopped : 0;
    insights.push(ad.last28 >= 20 ? `Heavy creative testing: ${ad.last28} new ads in the last 4 weeks.` : ad.last28 > 0 ? `${ad.last28} new ads in the last 4 weeks.` : "No new ads in the last 4 weeks.");
    if (ad.stopped >= 5) insights.push(killRate >= 0.5 ? `Cuts losers fast: ${Math.round(killRate * 100)}% of stopped ads ran 7 days or less.` : `Gives ads time: median stopped ad ran ${Math.round(Number(ad.median_life))} days.`);
    if (ad.evergreen) insights.push(`${ad.evergreen} evergreen ad${ad.evergreen > 1 ? "s" : ""} running 30+ days (likely winners).`);
  }
  if (stack.has("Subscriptions") || stack.has("Loyalty")) insights.push(`Invests in retention (${[...(stack.get("Subscriptions") ?? []), ...(stack.get("Loyalty") ?? [])].join(", ")}).`);
  if (stack.has("Email & SMS")) insights.push(`Collects emails/SMS with ${stack.get("Email & SMS")!.join(", ")}.`);
  if (pixelsNoAds.length) insights.push(`Has ${pixelsNoAds.join(", ")} installed but no ads found there yet: may advertise without public library entries or be preparing to.`);
  if (stack.has("Price testing")) insights.push("Runs price A/B tests (Intelligems).");

  return {
    shop, insights, events,
    launches: { months, last90, medianGapDays: median(gaps), lastLaunch: launchDates[0] ? new Date(launchDates[0]) : null },
    pricing: { median: med, min: ps.length ? Math.min(...ps) : null, max: ps.length ? Math.max(...ps) : null, saleShare,
      avgDiscount: discounts.length ? discounts.reduce((a, b) => a + b, 0) / discounts.length : null,
      charmShare: ps.length ? charm / ps.length : null, buckets, promo: promo.reverse() },
    ads: { ...ad, weeks, mix, platforms, ctas, countries, weekday, offerWords },
    stack: [...stack.entries()].sort((a, b) => a[0].localeCompare(b[0])), pixels, pixelsNoAds,
  };
}

export interface ActivityFilters { kind?: string; tracked?: boolean; days?: number; page?: number }
export async function activityFeed(f: ActivityFilters) {
  await connection();
  const days = f.days ?? 7;
  const where = sql`
    where e.day > current_date - ${days}::int
    ${f.kind ? sql`and e.kind = ${f.kind}` : sql``}
    ${f.tracked ? sql`and exists (select 1 from tracked_shops t where t.shop_id = e.shop_id)` : sql``}`;
  const rows = await sql<Row[]>`
    select e.*, s.domain, s.name shop_name from store_events e join shops s on s.id = e.shop_id
    ${where} order by e.day desc, e.id desc limit 200`;
  const summary = await sql<{ kind: string; n: number; shops: number }[]>`
    select e.kind, count(*)::int n, count(distinct e.shop_id)::int shops from store_events e ${where} group by 1 order by 2 desc`;
  const movers = await sql<Row[]>`
    select s.id, s.domain, s.name, count(*)::int n, array_agg(distinct e.kind) kinds
    from store_events e join shops s on s.id = e.shop_id ${where}
    group by s.id order by n desc limit 8`;
  return { rows, summary, movers };
}
