import { sql } from "../db";
import { isLikelyStoreDomain, toDomain } from "../http";
import { ACTORS, PRICE_PER_RESULT, runActor } from "./apify";
import { CPM, extractAdFields } from "./adfields";
import { upsertShop } from "./shopify";

type Any = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

export type Platform = "meta" | "tiktok" | "google" | "snap" | "linkedin" | "pinterest";
export const PLATFORMS: [Platform, string][] = [
  ["meta", "Meta"], ["tiktok", "TikTok"], ["google", "Google & YouTube"], ["snap", "Snapchat"], ["linkedin", "LinkedIn"], ["pinterest", "Pinterest"],
];

export interface NormalizedAd {
  id: string; platform: Platform;
  advertiser: { id: string; name: string | null; pageUrl: string | null; avatar: string | null; followers: number | null } | null;
  body: string | null; title: string | null; cta: string | null; linkUrl: string | null;
  mediaType: string | null; imageUrl: string | null; videoUrl: string | null;
  platforms: string[]; countries: string[]; startDate: string | null; endDate: string | null;
  isActive: boolean; variants: number; euReach: number | null; spendLow: number | null; spendHigh: number | null;
  likes: number | null; views: number | null; raw: Any;
}

const first = (...v: unknown[]) => v.find((x) => x !== undefined && x !== null && x !== "") as any; // eslint-disable-line @typescript-eslint/no-explicit-any
const num = (v: unknown) => (v == null || v === "" || Number.isNaN(Number(v)) ? null : Number(v));
const arr = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : v ? [String(v)] : []);
function date(v: unknown): string | null {
  if (v == null || v === "") return null;
  const d = typeof v === "number" ? new Date(v < 1e12 ? v * 1000 : v) : new Date(String(v));
  return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
}

/** Accepts both flattened output (harshmaur) and raw Ad Library shape (snapshot.*). */
export function normalizeMetaAd(a: Any): NormalizedAd | null {
  const s: Any = a.snapshot ?? {};
  const card: Any = s.cards?.[0] ?? {};
  const adId = first(a.ad_archive_id, a.adArchiveID, a.adArchiveId, a.ad_id, a.id);
  if (!adId) return null;
  const pageId = first(a.page_id, a.pageID, a.pageId, s.page_id);
  const images = arr(first(a.image_urls, a.images)).concat(
    (s.images ?? []).map((i: Any) => i.original_image_url ?? i.resized_image_url),
    card.original_image_url ? [card.original_image_url] : [],
  ).filter(Boolean);
  const videos = arr(first(a.video_urls)).concat(
    (s.videos ?? []).map((v: Any) => v.video_hd_url ?? v.video_sd_url),
    card.video_hd_url ? [card.video_hd_url] : card.video_sd_url ? [card.video_sd_url] : [],
  ).filter(Boolean);
  const preview = first(arr(a.video_preview_image_urls)[0], s.videos?.[0]?.video_preview_image_url, card.video_preview_image_url);
  const cards = num(first(a.card_count, s.cards?.length)) ?? 0;
  const mediaType = String(first(a.media_type, s.display_format, videos.length ? "video" : images.length ? "image" : "text")).toLowerCase();
  const body = first(a.ad_text, s.body?.text, typeof s.body === "string" ? s.body : null, card.body);
  return {
    id: `meta:${adId}`,
    platform: "meta",
    advertiser: pageId
      ? {
          id: `meta:${pageId}`,
          name: first(a.page_name, a.pageName, s.page_name) ?? null,
          pageUrl: first(a.page_url, s.page_profile_uri) ?? null,
          avatar: first(a.page_profile_picture_url, s.page_profile_picture_url) ?? null,
          followers: num(first(a.page_like_count, s.page_like_count)),
        }
      : null,
    body: body ?? null,
    title: first(a.headline, s.title, card.title) ?? null,
    cta: first(a.cta_text, s.cta_text, card.cta_text) ?? null,
    linkUrl: first(a.link_url, s.link_url, card.link_url) ?? null,
    mediaType: cards > 1 || mediaType.includes("carousel") || mediaType === "dco" ? "carousel" : mediaType.includes("video") ? "video" : mediaType.includes("image") ? "image" : mediaType,
    imageUrl: first(images[0], preview) ?? null,
    videoUrl: videos[0] ?? null,
    platforms: arr(first(a.platforms, a.publisher_platform, a.publisherPlatform)).map((p) => p.toLowerCase()),
    countries: arr(first(a.audience_countries, a.countries, a.targeted_or_reached_countries)),
    startDate: date(first(a.start_date_iso, a.start_date, a.startDate)),
    endDate: date(first(a.end_date_iso, a.end_date, a.endDate)),
    isActive: Boolean(first(a.is_active, a.isActive, true)),
    variants: num(first(a.collation_count, a.collationCount)) ?? 1,
    euReach: num(first(a.audience_total_reach, a.eu_total_reach, a.reach_upper)),
    spendLow: num(first(a.spend_lower, a.spend?.lower_bound)),
    spendHigh: num(first(a.spend_upper, a.spend?.upper_bound)),
    likes: null,
    views: num(first(a.impressions_upper)),
    raw: a,
  };
}

const firstUrl = (v: unknown): string | undefined => {
  if (!v) return undefined;
  if (typeof v === "string") return v;
  if (Array.isArray(v)) return firstUrl(v[0]);
  if (typeof v === "object") return firstUrl((v as Any).url ?? (v as Any).src ?? (v as Any).uri);
  return undefined;
};

/**
 * Normaliser for every non-Meta library. Field names differ per source, so it tries each known spelling:
 * TikTok (aurelix), Google Ads Transparency (dltik), LinkedIn (azzouzana), Pinterest (automation-lab), Snap Ads Gallery API.
 */
export function normalizeGenericAd(platform: Exclude<Platform, "meta">, a: Any): NormalizedAd | null {
  const p: Any = a.ad_preview ?? a; // Snap wraps each ad
  const adId = first(p.ad_id, p.adId, p.creative_id, p.creativeId, p.id, p.video_id);
  if (!adId) return null;
  const advName = first(p.advertiser_name, p.advertiserName, p.advertiser, arr(p.advertiserNames)[0], p.paying_advertiser_name,
    p.profile_name, p.brand_name, p.accountOwner, p.paid_for_by);
  const advId = first(p.advertiser_id, p.advertiserId, p.advertiser_business_id, p.profile_id, advName);
  const video = firstUrl(first(p.video_url, p.videoUrl, p.video_urls, p.video?.url, p.media_url && /\.mp4/.test(p.media_url) ? p.media_url : null, p.top_snap_media_url));
  const image = firstUrl(first(p.image_url, p.imageUrl, p.image, p.image_urls, p.cover_urls, p.video_cover_urls, p.videoThumbnail,
    p.thumbnail_url, p.preview_image_url, p.cover, p.thumbnail, p.media_url));
  const format = String(first(p.format, p.creativeType, p.creative_type, p.adType, p.type, video ? "video" : image ? "image" : "text")).toLowerCase();
  const lastShown = first(p.last_shown, p.lastShown, p.endDate, p.end_date);
  const reach = num(first(p.unique_users_seen, p.euUserCount, p.totalImpressions, p.impressions_total, p.impressions, p.estimated_audience));
  const platforms: string[] = [platform];
  if (platform === "google" && (video || format.includes("video"))) platforms.push("youtube");
  return {
    id: `${platform}:${adId}`,
    platform,
    advertiser: advId
      ? { id: `${platform}:${advId}`, name: advName ?? null, pageUrl: first(p.tiktok_account_url, p.advertiserLinkedinPage) ?? null,
          avatar: first(p.advertiserLogo) ?? null, followers: num(first(p.tiktok_business_account_followers)) }
      : null,
    body: first(p.ad_text, p.description, p.text, p.caption, p.body, p.ad_title) ?? null,
    title: first(p.headline, p.title, p.name) ?? null,
    cta: first(p.call_to_action, p.cta, p.call_to_action_type) ?? null,
    linkUrl: first(p.landing_url, p.landingUrl, p.landing_page_url, p.destinationUrl, p.landing_page, p.landingPage, p.destination_url, p.web_view_url) ?? null,
    mediaType: format.includes("video") || video ? "video" : format.includes("carousel") ? "carousel" : image ? "image" : "text",
    imageUrl: image ?? null,
    videoUrl: video ?? null,
    platforms,
    countries: arr(first(p.countries, p.targeting?.regions, p.region, p.search_region, p.country_code, p.regions)).map((c) => c.toUpperCase()),
    startDate: date(first(p.first_shown, p.firstShown, p.startDate, p.start_date, p.created_at, p.create_time)),
    endDate: date(lastShown),
    isActive: p.removed === true ? false : !lastShown || Date.now() - new Date(lastShown).getTime() < 3 * 864e5,
    variants: num(first(p.variant_count, p.variants)) ?? 1,
    euReach: reach, spendLow: null, spendHigh: null,
    likes: num(first(p.like, p.likes, p.digg_count)),
    views: num(first(p.play, p.views, p.play_count)),
    raw: a,
  };
}

/** Save ads, link them to advertisers and shops; new store domains get discovered automatically. */
export async function saveAds(ads: NormalizedAd[], opts: { discover?: boolean; shopId?: number } = {}) {
  let saved = 0, discovered = 0;
  const shopCache = new Map<string, number | null>();
  for (const ad of ads) {
    const domain = toDomain(ad.linkUrl);
    let shopId: number | null = opts.shopId ?? null;
    if (!shopId && domain && isLikelyStoreDomain(domain)) {
      if (!shopCache.has(domain)) {
        const [existing] = await sql<{ id: number }[]>`select id from shops where domain = ${domain}`;
        if (existing) shopCache.set(domain, Number(existing.id));
        else if (opts.discover) {
          shopCache.set(domain, await upsertShop(domain, `ads:${ad.platform}`));
          discovered++;
        } else shopCache.set(domain, null);
      }
      shopId = shopCache.get(domain) ?? null;
    }
    if (ad.advertiser) {
      const a = ad.advertiser;
      await sql`
        insert into advertisers (id, platform, name, page_url, avatar_url, followers, shop_id)
        values (${a.id}, ${ad.platform}, ${a.name}, ${a.pageUrl}, ${a.avatar}, ${a.followers}, ${shopId})
        on conflict (id) do update set name = coalesce(excluded.name, advertisers.name),
          page_url = coalesce(excluded.page_url, advertisers.page_url),
          avatar_url = coalesce(excluded.avatar_url, advertisers.avatar_url),
          followers = coalesce(excluded.followers, advertisers.followers),
          shop_id = coalesce(advertisers.shop_id, excluded.shop_id), last_seen = now()`;
    }
    const f = extractAdFields(ad.raw ?? {});
    const countries = ad.countries.length ? ad.countries : f.countries;
    const spendLow = ad.spendLow ?? f.spend?.[0] ?? null, spendHigh = ad.spendHigh ?? f.spend?.[1] ?? null;
    const euReach = ad.euReach ?? (f.reach != null ? Math.round(f.reach) : null);
    const lastShown = f.lastShown && !Number.isNaN(new Date(f.lastShown).getTime()) ? new Date(f.lastShown).toISOString().slice(0, 10) : null;
    await sql`
      insert into ads (id, platform, advertiser_id, shop_id, body, title, cta, link_url, landing_domain, media_type,
        image_url, video_url, platforms, countries, start_date, end_date, is_active, variants, eu_reach,
        spend_low, spend_high, likes, views, raw, impressions_low, impressions_high, spend_currency, country_reach,
        demographics, targeting, last_shown)
      values (${ad.id}, ${ad.platform}, ${ad.advertiser?.id ?? null}, ${shopId}, ${ad.body}, ${ad.title}, ${ad.cta},
        ${ad.linkUrl}, ${domain}, ${ad.mediaType}, ${ad.imageUrl}, ${ad.videoUrl}, ${ad.platforms}, ${countries},
        ${ad.startDate}, ${ad.endDate}, ${ad.isActive}, ${ad.variants}, ${euReach}, ${spendLow}, ${spendHigh},
        ${ad.likes}, ${ad.views}, ${sql.json(ad.raw)}, ${f.impressions?.[0] ?? null}, ${f.impressions?.[1] ?? null},
        ${f.currency}, ${f.countryReach ? sql.json(f.countryReach) : null}, ${f.demographics ? sql.json(f.demographics as never) : null},
        ${f.targeting ? sql.json(f.targeting as never) : null}, ${lastShown})
      on conflict (id) do update set is_active = excluded.is_active, end_date = excluded.end_date,
        variants = greatest(ads.variants, excluded.variants), eu_reach = coalesce(excluded.eu_reach, ads.eu_reach),
        image_url = coalesce(excluded.image_url, ads.image_url), video_url = coalesce(excluded.video_url, ads.video_url),
        shop_id = coalesce(ads.shop_id, excluded.shop_id), likes = coalesce(excluded.likes, ads.likes),
        views = coalesce(excluded.views, ads.views), last_seen = now(),
        countries = case when cardinality(excluded.countries) > 0 then excluded.countries else ads.countries end,
        spend_low = coalesce(excluded.spend_low, ads.spend_low), spend_high = coalesce(excluded.spend_high, ads.spend_high),
        impressions_low = coalesce(excluded.impressions_low, ads.impressions_low),
        impressions_high = coalesce(excluded.impressions_high, ads.impressions_high),
        spend_currency = coalesce(excluded.spend_currency, ads.spend_currency),
        country_reach = coalesce(excluded.country_reach, ads.country_reach),
        demographics = coalesce(excluded.demographics, ads.demographics),
        targeting = coalesce(excluded.targeting, ads.targeting), last_shown = coalesce(excluded.last_shown, ads.last_shown)`;
    await sql`
      insert into ad_snapshots (ad_id, variants, eu_reach, is_active) values (${ad.id}, ${ad.variants}, ${ad.euReach}, ${ad.isActive})
      on conflict (ad_id, day) do update set variants = greatest(ad_snapshots.variants, excluded.variants),
        eu_reach = coalesce(excluded.eu_reach, ad_snapshots.eu_reach), is_active = excluded.is_active`;
    saved++;
  }
  return { saved, discovered };
}

const libraryUrl = (q: string, country = "ALL") =>
  `https://www.facebook.com/ads/library/?active_status=active&ad_type=all&country=${country}` +
  `&q=${encodeURIComponent(q)}&search_type=keyword_unordered&media_type=all`;

/** Discovery: search the Meta Ad Library for keywords and pull new advertisers/shops in. */
export async function collectMetaByKeyword(query: string, country = "ALL", max = 200) {
  const items = await runActor<Any>(
    ACTORS.meta,
    { urls: [{ url: libraryUrl(query, country) }], count: max, limitPerSource: max, scrapeAdDetails: false },
    max, PRICE_PER_RESULT.meta,
  );
  return saveAds(items.map(normalizeMetaAd).filter(Boolean) as NormalizedAd[], { discover: true });
}

/** Tracking: all active ads that point to one shop's domain. */
export async function collectMetaForShop(shopId: number, domain: string, max = 100) {
  const items = await runActor<Any>(
    ACTORS.meta,
    { urls: [{ url: libraryUrl(domain) }], count: max, limitPerSource: max, scrapeAdDetails: true },
    max, PRICE_PER_RESULT.meta,
  );
  const ads = (items.map(normalizeMetaAd).filter(Boolean) as NormalizedAd[]).filter((a) => {
    const d = toDomain(a.linkUrl);
    return !d || d === domain || d.endsWith("." + domain);
  });
  return saveAds(ads, { shopId });
}

const EU = ["DE", "FR", "IT", "ES", "NL", "BE", "AT", "SE", "PL", "IE", "DK", "FI", "PT"];

/** Snap's Ads Gallery API is free and needs no key (ads shown in the EU in the last 12 months). */
async function snapSearch(advertiser: string, max: number): Promise<Any[]> {
  const out: Any[] = [];
  const end = new Date().toISOString().slice(0, 10);
  const start = new Date(Date.now() - 365 * 864e5).toISOString().slice(0, 10);
  let url: string | null = "https://adsapi.snapchat.com/v1/ads_library/ads/search";
  for (let page = 0; url && page < 5 && out.length < max; page++) {
    const res: Response = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ paying_advertiser_name: advertiser, countries: EU.map((c) => c.toLowerCase()), start_date: start, end_date: end }),
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) break;
    const j = (await res.json()) as Any;
    out.push(...(j.ad_previews ?? []).map((x: Any) => x.ad_preview ?? x));
    url = j.paging?.next_link ?? null;
  }
  return out.slice(0, max);
}

/** Actor input for each library, searching by keyword/brand. */
function actorInput(platform: Exclude<Platform, "meta" | "snap">, query: string, country: string, max: number): Record<string, unknown> {
  const c = country && country !== "ALL" ? country.toUpperCase() : "";
  switch (platform) {
    case "tiktok": return { queries: [query], maxResultsPerQuery: max, days: 30, includeDetails: true, ...(c ? { country: c } : {}) };
    case "google": return { searchQuery: query, region: c || "ANYWHERE", topAdvertisersPerQuery: 2, maxResultsPerAdvertiser: Math.min(100, Math.ceil(max / 2)) };
    case "linkedin": return { startUrl: `https://www.linkedin.com/ad-library/search?keyword=${encodeURIComponent(query)}${c ? `&countries=${c}` : ""}`, maxItems: max, extractDetails: true };
    case "pinterest": return { country: EU.includes(c) ? c : "DE", advertiserName: query, maxItems: max };
  }
}

/**
 * Pull ads from any non-Meta library. With shopId the ads are attached to that shop (tracking);
 * otherwise store domains found in landing pages are discovered.
 */
export async function collectPlatform(platform: Exclude<Platform, "meta">, query: string, opts: { country?: string; max?: number; shopId?: number; match?: { domain: string; brand: string } } = {}) {
  const max = opts.max ?? 30;
  let items: Any[];
  if (platform === "snap") items = await snapSearch(query, max);
  else {
    const actor = ACTORS[platform];
    if (!actor) return { saved: 0, discovered: 0, skipped: `no ${platform} actor configured` };
    items = await runActor<Any>(actor, actorInput(platform, query, opts.country ?? "ALL", max), max, PRICE_PER_RESULT[platform]);
  }
  let ads = items.map((i) => normalizeGenericAd(platform, i)).filter(Boolean) as NormalizedAd[];
  if (opts.match) {
    // Name searches return look-alike brands: keep ads that land on the shop, or (with no landing page) whose advertiser name matches.
    const { domain, brand } = opts.match;
    const norm = (x: string) => x.toLowerCase().replace(/[^a-z0-9]/g, "");
    const b = norm(brand);
    ads = ads.filter((a) => {
      const d = toDomain(a.linkUrl);
      if (d) return d === domain || d.endsWith("." + domain);
      const n = norm(a.advertiser?.name ?? "");
      return !!n && !!b && (n.includes(b) || b.includes(n));
    });
  }
  return saveAds(ads, opts.shopId ? { shopId: opts.shopId } : { discover: true });
}

/** Back-compat for older callers. */
export const collectGeneric = (platform: "tiktok" | "google", input: Record<string, unknown>, max = 100) =>
  collectPlatform(platform, String(input.keyword ?? input.query ?? ""), { country: String(input.country ?? "ALL"), max });

/** Recompute per-shop and per-advertiser ad counts, and link ads to products by landing URL. */
export async function refreshAdRollups() {
  await sql`update ads set is_active = false where is_active and last_seen < now() - interval '4 days'`;
  await sql`
    update ads a set product_id = p.id from products p
    where a.product_id is null and a.shop_id = p.shop_id and a.link_url ilike '%/products/' || p.handle || '%'`;
  await sql`
    update products p set ad_count = coalesce(x.n, 0)
    from (select product_id, count(*) n from ads where product_id is not null group by 1) x
    where x.product_id = p.id`;
  await sql`
    update shops s set active_ads = coalesce(x.active, 0), total_ads = coalesce(x.total, 0)
    from (select shop_id, count(*) total, count(*) filter (where is_active) active from ads where shop_id is not null group by 1) x
    where x.shop_id = s.id`;
  await sql`
    update advertisers v set total_ads = x.total, active_ads = x.active
    from (select advertiser_id, count(*) total, count(*) filter (where is_active) active from ads where advertiser_id is not null group by 1) x
    where x.advertiser_id = v.id`;
  await computeAdMetrics();
}

/**
 * Views, spend and scaling per ad. Platforms only publish exact figures in some cases, so every number
 * records its basis, best first:
 *  - reported:    the library published a spend range → midpoint
 *  - impressions: the library published impressions (TikTok, LinkedIn, Google, Snap under EU rules) × platform CPM
 *  - reach:       Meta/Pinterest EU reach × 1.5 impressions per person × platform CPM
 *  - runtime:     days running × $8/day × √copies (long-running, many-copy ads are the funded ones)
 * Scaling = copies Meta added in the last 7 days, from daily ad snapshots.
 */
export async function computeAdMetrics() {
  const cpm = sql`(case when a.platform = 'google' and a.media_type = 'video' then ${CPM.youtube}
    ${sql.unsafe(Object.entries(CPM).map(([k, v]) => `when a.platform = '${k}' then ${v}`).join(" "))} else 10 end)`;
  const days = sql`greatest(1, coalesce(coalesce(a.end_date, a.last_shown, current_date) - a.start_date, 1))`;
  await sql`
    update ads a set
      spend_basis = case when a.spend_low is not null or a.spend_high is not null then 'reported'
                         when a.impressions_low is not null or a.impressions_high is not null then 'impressions'
                         when a.eu_reach > 0 then 'reach' else 'runtime' end,
      est_impressions = round(case
        when a.impressions_low is not null and a.impressions_high is not null then (a.impressions_low + a.impressions_high) / 2.0
        when a.impressions_high is not null then a.impressions_high / 2.0
        when a.impressions_low is not null then a.impressions_low * 1.5
        when a.eu_reach > 0 then a.eu_reach * 1.5
        when a.views > 0 then a.views
        else ${days} * 8 * sqrt(greatest(a.variants, 1)) / ${cpm} * 1000 end)`;
  await sql`
    update ads a set est_spend = round(case
        when a.spend_low is not null or a.spend_high is not null then (coalesce(a.spend_low, a.spend_high) + coalesce(a.spend_high, a.spend_low)) / 2
        else a.est_impressions * ${cpm} / 1000.0 end)`;
  await sql`update ads a set est_daily_spend = round(a.est_spend / ${days}, 2)`;
  await sql`
    update ads a set variants_7d = greatest(0, a.variants - x.v) from (
      select distinct on (ad_id) ad_id, variants v from ad_snapshots
      where day <= current_date - 6 order by ad_id, day desc
    ) x where x.ad_id = a.id`;
  await sql`
    update shops s set est_ad_spend = x.spend, ad_spend_basis = x.basis, est_impressions = x.imp from (
      select shop_id, round(sum(est_daily_spend) filter (where is_active) * 30) spend,
        round(sum(est_impressions)) imp,
        (array_agg(spend_basis order by case spend_basis when 'reported' then 0 when 'impressions' then 1 when 'reach' then 2 else 3 end))[1] basis
      from ads where shop_id is not null group by 1
    ) x where x.shop_id = s.id`;
  await sql`update shops set est_ad_spend = 0 where active_ads = 0 and est_ad_spend > 0`;
  await sql`
    update products p set est_ad_spend = x.spend from (
      select product_id, round(sum(est_daily_spend) * 30) spend from ads where is_active and product_id is not null group by 1
    ) x where x.product_id = p.id`;
}

/**
 * On-demand: look one brand up in every ad library at once (Meta by domain, Google by domain, the rest by
 * brand name with matching). Paid lookups stay inside the monthly Apify cap; Snap is free.
 */
export async function collectAllForShop(shopId: number, opts: { max?: number } = {}) {
  const [s] = await sql<{ domain: string; name: string | null }[]>`select domain, name from shops where id = ${shopId}`;
  if (!s) return { saved: 0, errors: ["shop not found"] };
  const max = opts.max ?? 30;
  const brand = (s.name ?? s.domain.split(".")[0]).trim();
  const match = { domain: s.domain, brand };
  const jobs: [string, () => Promise<{ saved: number }>][] = [
    ["meta", () => collectMetaForShop(shopId, s.domain, Math.max(max, 60))],
    ...(["google", "tiktok", "snap", "pinterest", "linkedin"] as const).map((p) =>
      [p, () => collectPlatform(p, p === "google" ? s.domain : brand, { max, shopId, match })] as [string, () => Promise<{ saved: number }>]),
  ];
  const results = await Promise.allSettled(jobs.map(([, fn]) => fn()));
  const byPlatform: Record<string, number | string> = {};
  let saved = 0;
  results.forEach((r, i) => {
    const name = jobs[i][0];
    if (r.status === "fulfilled") { byPlatform[name] = r.value.saved; saved += r.value.saved; }
    else byPlatform[name] = `error: ${r.reason instanceof Error ? r.reason.message : String(r.reason)}`.slice(0, 160);
  });
  await sql`update shops set ads_checked = now() where id = ${shopId}`;
  await sql`update tracked_shops set extras_checked = now() where shop_id = ${shopId}`;
  await refreshAdRollups();
  return { saved, byPlatform };
}
