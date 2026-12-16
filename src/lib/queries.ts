import { connection } from "next/server";
import { sql } from "./db";

export const PAGE_SIZE = 48;

/* eslint-disable @typescript-eslint/no-explicit-any */
export type Row = Record<string, any>;

const like = (q?: string) => (q ? `%${q.replace(/[%_]/g, "")}%` : null);

export async function overview() {
  await connection();
  const [counts] = await sql<Row[]>`
    select (select count(*) from shops where is_shopify)::int shops,
           (select count(*) from tracked_shops)::int tracked,
           (select count(*) from products)::int products,
           (select count(*) from ads)::int ads,
           (select count(*) from ads where is_active)::int active_ads,
           (select count(*) from advertisers)::int advertisers,
           (select count(*) from shops where first_seen > now() - interval '7 days')::int new_shops,
           (select count(*) from ads where first_seen > now() - interval '1 day')::int new_ads`;
  const growing = await sql<Row[]>`select * from shops where is_shopify order by growth_score desc nulls last, active_ads desc limit 6`;
  const products = await sql<Row[]>`
    select p.*, s.domain, s.currency from products p join shops s on s.id = p.shop_id
    where p.published_at > now() - interval '60 days' order by p.est_monthly_revenue desc nulls last limit 8`;
  const ads = await sql<Row[]>`
    select a.*, v.name adv_name from ads a left join advertisers v on v.id = a.advertiser_id
    where a.is_active order by a.variants desc, a.start_date asc nulls last limit 8`;
  const selling = await sql<Row[]>`
    select p.*, s.domain, s.currency from products p join shops s on s.id = p.shop_id
    where p.activity_30d > 0 order by p.activity_30d desc, p.est_monthly_revenue desc nulls last limit 8`;
  const alerts = await sql<Row[]>`select a.*, s.domain from alerts a join shops s on s.id = a.shop_id order by a.created_at desc limit 8`;
  const runs = await sql<Row[]>`select distinct on (job) * from collector_runs order by job, started_at desc`;
  return { counts, growing, products, selling, ads, alerts, runs };
}

export interface ShopFilters {
  q?: string; niche?: string; country?: string; currency?: string; theme?: string; app?: string;
  minAds?: number; minProducts?: number; maxProducts?: number; minPrice?: number; maxPrice?: number;
  traffic?: string; added?: number; sort?: string; page?: number;
}
export async function listShops(f: ShopFilters) {
  await connection();
  const order = {
    growth: sql`growth_score desc nulls last`,
    revenue: sql`est_monthly_revenue desc nulls last`,
    ads: sql`active_ads desc`,
    traffic: sql`est_monthly_visits desc nulls last, traffic_rank asc nulls last`,
    activity: sql`sales_activity desc nulls last`,
    adspend: sql`est_ad_spend desc nulls last`,
    oldest: sql`store_since asc nulls last`,
    products: sql`product_count desc nulls last`,
    newest: sql`first_seen desc`,
  }[f.sort ?? "growth"] ?? sql`growth_score desc nulls last`;
  const trafficMax = { vhigh: 20000, high: 100000, medium: 400000, low: 1000000 }[f.traffic ?? ""] ?? null;
  const where = sql`
    where is_shopify
    ${f.q ? sql`and (domain ilike ${like(f.q)} or name ilike ${like(f.q)} or description ilike ${like(f.q)})` : sql``}
    ${f.niche ? sql`and niche = ${f.niche}` : sql``}
    ${f.country ? sql`and country = ${f.country}` : sql``}
    ${f.currency ? sql`and currency = ${f.currency}` : sql``}
    ${f.theme ? sql`and theme_name ilike ${like(f.theme)}` : sql``}
    ${f.app ? sql`and apps ? ${f.app}` : sql``}
    ${f.minAds != null ? sql`and active_ads >= ${f.minAds}` : sql``}
    ${f.minProducts != null ? sql`and product_count >= ${f.minProducts}` : sql``}
    ${f.maxProducts != null ? sql`and product_count <= ${f.maxProducts}` : sql``}
    ${f.minPrice != null ? sql`and avg_price >= ${f.minPrice}` : sql``}
    ${f.maxPrice != null ? sql`and avg_price <= ${f.maxPrice}` : sql``}
    ${trafficMax ? sql`and traffic_rank <= ${trafficMax}` : sql``}
    ${f.added ? sql`and first_seen > now() - make_interval(days => ${f.added})` : sql``}`;
  const page = Math.max(1, f.page ?? 1);
  const rows = await sql<Row[]>`
    select s.*, exists(select 1 from tracked_shops t where t.shop_id = s.id) tracked
    from shops s ${where} order by ${order} limit ${PAGE_SIZE} offset ${(page - 1) * PAGE_SIZE}`;
  const [{ n }] = await sql<Row[]>`select count(*)::int n from shops ${where}`;
  return { rows, total: n as number, page };
}

export async function facets() {
  await connection();
  const niches = await sql<Row[]>`select niche v, count(*)::int n from shops where niche is not null and is_shopify group by 1 order by 2 desc`;
  const countries = await sql<Row[]>`select country v, count(*)::int n from shops where country is not null and is_shopify group by 1 order by 2 desc limit 60`;
  const currencies = await sql<Row[]>`select currency v, count(*)::int n from shops where currency is not null and is_shopify group by 1 order by 2 desc limit 40`;
  const apps = await sql<Row[]>`select a v, count(*)::int n from shops, jsonb_array_elements_text(apps) a group by 1 order by 2 desc limit 60`;
  return { niches, countries, currencies, apps };
}

export async function getShop(id: number) {
  await connection();
  const [shop] = await sql<Row[]>`
    select s.*, exists(select 1 from tracked_shops t where t.shop_id = s.id) tracked from shops s where id = ${id}`;
  if (!shop) return null;
  const snapshots = await sql<Row[]>`select * from shop_snapshots where shop_id = ${id} order by day asc limit 120`;
  const advertisers = await sql<Row[]>`select * from advertisers where shop_id = ${id} order by active_ads desc`;
  const [adStats] = await sql<Row[]>`
    select count(*)::int total, count(*) filter (where is_active)::int active,
      count(*) filter (where media_type = 'video')::int videos, count(*) filter (where media_type = 'image')::int images,
      count(*) filter (where media_type = 'carousel')::int carousels, min(start_date) oldest,
      count(*) filter (where first_seen > now() - interval '7 days')::int last7
    from ads where shop_id = ${id}`;
  return { shop, snapshots, advertisers, adStats };
}

export async function shopProducts(id: number, sort = "bestsellers", limit = 120) {
  const order = {
    bestsellers: sql`best_seller_rank asc nulls last, est_monthly_revenue desc nulls last`,
    newest: sql`published_at desc nulls last`,
    price: sql`price desc nulls last`,
    ads: sql`ad_count desc, best_seller_rank asc nulls last`,
    activity: sql`activity_30d desc nulls last, best_seller_rank asc nulls last`,
    reviews: sql`reviews_30d desc nulls last, review_count desc nulls last`,
  }[sort] ?? sql`best_seller_rank asc nulls last`;
  return sql<Row[]>`select * from products where shop_id = ${id} order by ${order} limit ${limit}`;
}

export async function similarShops(id: number, limit = 12) {
  return sql<Row[]>`
    with me as (select * from shops where id = ${id}),
    my_types as (select distinct lower(product_type) t from products where shop_id = ${id} and product_type is not null)
    select s.*,
      (case when s.niche = me.niche then 3 else 0 end)
      + (select count(*) from (select distinct lower(product_type) t from products p where p.shop_id = s.id) x where x.t in (select t from my_types))
      + (case when s.avg_price between me.avg_price * 0.6 and me.avg_price * 1.6 then 1 else 0 end)
      + (case when s.country = me.country then 1 else 0 end) as score
    from shops s, me
    where s.id <> me.id and s.is_shopify and (s.niche = me.niche or me.niche is null)
    order by score desc, s.active_ads desc limit ${limit}`;
}

export interface ProductFilters {
  q?: string; niche?: string; minPrice?: number; maxPrice?: number; days?: number; hasAds?: boolean;
  shop?: number; sort?: string; page?: number; currency?: string;
}
export async function listProducts(f: ProductFilters) {
  await connection();
  const order = {
    revenue: sql`p.est_monthly_revenue desc nulls last`,
    newest: sql`p.published_at desc nulls last`,
    ads: sql`p.ad_count desc, p.est_monthly_revenue desc nulls last`,
    discount: sql`(p.compare_at_price - p.price) / nullif(p.compare_at_price, 0) desc nulls last`,
    price_low: sql`p.price asc nulls last`,
    price_high: sql`p.price desc nulls last`,
    activity: sql`p.activity_30d desc nulls last, p.est_monthly_revenue desc nulls last`,
    reviews: sql`p.reviews_30d desc nulls last, p.review_count desc nulls last`,
  }[f.sort ?? "revenue"] ?? sql`p.est_monthly_revenue desc nulls last`;
  const where = sql`
    where p.available
    ${f.q ? sql`and (p.title ilike ${like(f.q)} or p.product_type ilike ${like(f.q)} or ${f.q.toLowerCase()} = any(p.tags))` : sql``}
    ${f.niche ? sql`and s.niche = ${f.niche}` : sql``}
    ${f.currency ? sql`and s.currency = ${f.currency}` : sql``}
    ${f.minPrice != null ? sql`and p.price >= ${f.minPrice}` : sql``}
    ${f.maxPrice != null ? sql`and p.price <= ${f.maxPrice}` : sql``}
    ${f.days ? sql`and p.published_at > now() - make_interval(days => ${f.days})` : sql``}
    ${f.hasAds ? sql`and p.ad_count > 0` : sql``}
    ${f.shop ? sql`and p.shop_id = ${f.shop}` : sql``}`;
  const page = Math.max(1, f.page ?? 1);
  const rows = await sql<Row[]>`
    select p.*, s.domain, s.name shop_name, s.currency from products p join shops s on s.id = p.shop_id
    ${where} order by ${order} limit ${PAGE_SIZE} offset ${(page - 1) * PAGE_SIZE}`;
  const [{ n }] = await sql<Row[]>`select count(*)::int n from products p join shops s on s.id = p.shop_id ${where}`;
  return { rows, total: n as number, page };
}

export async function getProduct(id: string) {
  await connection();
  const [product] = await sql<Row[]>`
    select p.*, s.domain, s.name shop_name, s.currency from products p join shops s on s.id = p.shop_id where p.id = ${id}`;
  if (!product) return null;
  const history = await sql<Row[]>`select * from product_snapshots where product_id = ${id} order by day`;
  const ads = await sql<Row[]>`
    select a.*, v.name adv_name from ads a left join advertisers v on v.id = a.advertiser_id
    where a.product_id = ${id} order by a.is_active desc, a.start_date asc limit 40`;
  return { product, history, ads };
}

export interface AdFilters {
  q?: string; platform?: string; media?: string; status?: string; minDays?: number; maxDays?: number;
  country?: string; cta?: string; shop?: number; advertiser?: string; niche?: string; sort?: string; page?: number;
  started?: number;
}
export async function listAds(f: AdFilters) {
  await connection();
  const order = {
    longest: sql`a.start_date asc nulls last`,
    newest: sql`a.start_date desc nulls last`,
    variants: sql`a.variants desc, a.start_date asc nulls last`,
    reach: sql`a.eu_reach desc nulls last`,
    views: sql`a.views desc nulls last`,
    scaling: sql`a.variants_7d desc nulls last, a.variants desc`,
    spend: sql`a.est_spend desc nulls last`,
  }[f.sort ?? "variants"] ?? sql`a.variants desc`;
  const where = sql`
    where true
    ${f.q ? sql`and (a.body ilike ${like(f.q)} or a.title ilike ${like(f.q)} or v.name ilike ${like(f.q)} or a.landing_domain ilike ${like(f.q)})` : sql``}
    ${f.platform ? sql`and a.platform = ${f.platform}` : sql``}
    ${f.media ? sql`and a.media_type = ${f.media}` : sql``}
    ${f.status === "active" ? sql`and a.is_active` : f.status === "inactive" ? sql`and not a.is_active` : sql``}
    ${f.minDays != null ? sql`and a.start_date <= current_date - ${f.minDays}::int` : sql``}
    ${f.maxDays != null ? sql`and a.start_date >= current_date - ${f.maxDays}::int` : sql``}
    ${f.started ? sql`and a.start_date >= current_date - ${f.started}::int` : sql``}
    ${f.country ? sql`and ${f.country} = any(a.countries)` : sql``}
    ${f.cta ? sql`and a.cta ilike ${like(f.cta)}` : sql``}
    ${f.shop ? sql`and a.shop_id = ${f.shop}` : sql``}
    ${f.advertiser ? sql`and a.advertiser_id = ${f.advertiser}` : sql``}
    ${f.niche ? sql`and s.niche = ${f.niche}` : sql``}`;
  const page = Math.max(1, f.page ?? 1);
  const rows = await sql<Row[]>`
    select a.id, a.platform, a.advertiser_id, a.shop_id, a.product_id, a.body, a.title, a.cta, a.link_url, a.landing_domain,
      a.media_type, a.image_url, a.video_url, a.platforms, a.countries, a.start_date, a.end_date, a.is_active,
      a.variants, a.eu_reach, a.spend_low, a.spend_high, a.likes, a.views, a.first_seen,
      a.est_spend, a.est_daily_spend, a.spend_basis, a.variants_7d, a.est_impressions, a.impressions_low, a.impressions_high,
      a.last_shown, a.country_reach,
      v.name adv_name, v.avatar_url adv_avatar, s.domain, s.niche
    from ads a left join advertisers v on v.id = a.advertiser_id left join shops s on s.id = a.shop_id
    ${where} order by ${order} limit ${PAGE_SIZE} offset ${(page - 1) * PAGE_SIZE}`;
  const [{ n }] = await sql<Row[]>`
    select count(*)::int n from ads a left join advertisers v on v.id = a.advertiser_id left join shops s on s.id = a.shop_id ${where}`;
  return { rows, total: n as number, page };
}

export async function listAdvertisers(f: { q?: string; platform?: string; minAds?: number; sort?: string; page?: number }) {
  await connection();
  const order = { active: sql`v.active_ads desc`, total: sql`v.total_ads desc`, followers: sql`v.followers desc nulls last`, newest: sql`v.first_seen desc` }[f.sort ?? "active"] ?? sql`v.active_ads desc`;
  const where = sql`where true
    ${f.q ? sql`and (v.name ilike ${like(f.q)} or s.domain ilike ${like(f.q)})` : sql``}
    ${f.platform ? sql`and v.platform = ${f.platform}` : sql``}
    ${f.minAds != null ? sql`and v.active_ads >= ${f.minAds}` : sql``}`;
  const page = Math.max(1, f.page ?? 1);
  const rows = await sql<Row[]>`
    select v.*, s.domain, s.niche, s.est_monthly_revenue from advertisers v left join shops s on s.id = v.shop_id
    ${where} order by ${order} limit ${PAGE_SIZE} offset ${(page - 1) * PAGE_SIZE}`;
  const [{ n }] = await sql<Row[]>`select count(*)::int n from advertisers v left join shops s on s.id = v.shop_id ${where}`;
  return { rows, total: n as number, page };
}

export async function listLandingPages(f: { q?: string; minAds?: number; sort?: string; page?: number }) {
  await connection();
  const order = { ads: sql`l.active_ads desc, l.ad_count desc`, total: sql`l.ad_count desc`, newest: sql`l.latest_ad desc nulls last`, reach: sql`l.eu_reach desc nulls last` }[f.sort ?? "ads"] ?? sql`l.active_ads desc`;
  const where = sql`where true
    ${f.q ? sql`and l.url ilike ${like(f.q)}` : sql``}
    ${f.minAds != null ? sql`and l.ad_count >= ${f.minAds}` : sql``}`;
  const page = Math.max(1, f.page ?? 1);
  const rows = await sql<Row[]>`
    select l.*, s.name shop_name, s.niche, p.title product_title, p.image_url product_image, p.price, s.currency
    from landing_pages l left join shops s on s.id = l.shop_id left join products p on p.id = l.product_id
    ${where} order by ${order} limit ${PAGE_SIZE} offset ${(page - 1) * PAGE_SIZE}`;
  const [{ n }] = await sql<Row[]>`select count(*)::int n from landing_pages l ${where}`;
  return { rows, total: n as number, page };
}

export async function tracker() {
  await connection();
  const shops = await sql<Row[]>`
    select s.*, t.added_at,
      (select count(*) from products p where p.shop_id = s.id and p.first_seen > now() - interval '7 days')::int new_products_7d,
      (select count(*) from ads a where a.shop_id = s.id and a.first_seen > now() - interval '7 days')::int new_ads_7d
    from tracked_shops t join shops s on s.id = t.shop_id order by t.added_at desc`;
  const alerts = await sql<Row[]>`select a.*, s.domain from alerts a join shops s on s.id = a.shop_id order by a.created_at desc limit 100`;
  return { shops, alerts };
}

export async function listFolders() {
  await connection();
  return sql<Row[]>`
    select f.*, count(i.*)::int items from folders f left join folder_items i on i.folder_id = f.id group by f.id order by f.created_at desc`;
}

export async function getFolder(id: number) {
  await connection();
  const [folder] = await sql<Row[]>`select * from folders where id = ${id}`;
  if (!folder) return null;
  const shops = await sql<Row[]>`select s.* from folder_items i join shops s on s.id::text = i.item_id where i.folder_id = ${id} and i.item_type = 'shop'`;
  const products = await sql<Row[]>`select p.*, s.domain, s.currency from folder_items i join products p on p.id::text = i.item_id join shops s on s.id = p.shop_id where i.folder_id = ${id} and i.item_type = 'product'`;
  const ads = await sql<Row[]>`select a.*, v.name adv_name, s.domain from folder_items i join ads a on a.id = i.item_id left join advertisers v on v.id = a.advertiser_id left join shops s on s.id = a.shop_id where i.folder_id = ${id} and i.item_type = 'ad'`;
  return { folder, shops, products, ads };
}

export async function settingsData() {
  await connection();
  const searches = await sql<Row[]>`select * from ad_searches order by platform, query`;
  const usage = await sql<Row[]>`select * from api_usage order by month desc limit 6`;
  const runs = await sql<Row[]>`select * from collector_runs order by started_at desc limit 30`;
  return { searches, usage, runs };
}
