import { sql } from "../db";
import { isLikelyStoreDomain, toDomain } from "../http";
import { ACTORS, PRICE_PER_RESULT, runActor } from "./apify";
import { upsertShop } from "./shopify";

type Any = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

export interface NormalizedAd {
  id: string; platform: "meta" | "tiktok" | "google";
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

/** Best-effort normaliser for TikTok / Google ad actors (field names vary by actor). */
export function normalizeGenericAd(platform: "tiktok" | "google", a: Any): NormalizedAd | null {
  const adId = first(a.ad_id, a.adId, a.id, a.creativeId, a.creative_id, a.video_id);
  if (!adId) return null;
  const advId = first(a.advertiser_id, a.advertiserId, a.brand_name, a.advertiserName, a.advertiser_name);
  const video = first(a.video_url, a.videoUrl, a.video?.url, a.video_info?.video_url?.["720p"]);
  const image = first(a.image_url, a.imageUrl, a.cover, a.thumbnail, a.video_info?.cover, a.previewUrl, a.preview_image);
  return {
    id: `${platform}:${adId}`,
    platform,
    advertiser: advId
      ? { id: `${platform}:${advId}`, name: first(a.advertiser_name, a.advertiserName, a.brand_name) ?? null, pageUrl: null, avatar: null, followers: null }
      : null,
    body: first(a.ad_title, a.text, a.caption, a.description, a.body) ?? null,
    title: first(a.headline, a.title) ?? null,
    cta: first(a.cta, a.call_to_action) ?? null,
    linkUrl: first(a.landing_page, a.landingPage, a.landing_page_url, a.url, a.destination_url) ?? null,
    mediaType: video ? "video" : image ? "image" : String(first(a.format, a.ad_format, "text")).toLowerCase(),
    imageUrl: image ?? null,
    videoUrl: video ?? null,
    platforms: [platform],
    countries: arr(first(a.countries, a.country_code, a.regions)),
    startDate: date(first(a.first_shown, a.firstShown, a.first_shown_date, a.start_date, a.create_time)),
    endDate: date(first(a.last_shown, a.lastShown, a.last_shown_date, a.end_date)),
    isActive: !first(a.last_shown, a.lastShown) || (Date.now() - new Date(first(a.last_shown, a.lastShown)).getTime()) < 3 * 864e5,
    variants: 1,
    euReach: null, spendLow: null, spendHigh: null,
    likes: num(first(a.like, a.likes, a.digg_count)),
    views: num(first(a.play, a.views, a.impressions, a.play_count)),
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
    await sql`
      insert into ads (id, platform, advertiser_id, shop_id, body, title, cta, link_url, landing_domain, media_type,
        image_url, video_url, platforms, countries, start_date, end_date, is_active, variants, eu_reach,
        spend_low, spend_high, likes, views, raw)
      values (${ad.id}, ${ad.platform}, ${ad.advertiser?.id ?? null}, ${shopId}, ${ad.body}, ${ad.title}, ${ad.cta},
        ${ad.linkUrl}, ${domain}, ${ad.mediaType}, ${ad.imageUrl}, ${ad.videoUrl}, ${ad.platforms}, ${ad.countries},
        ${ad.startDate}, ${ad.endDate}, ${ad.isActive}, ${ad.variants}, ${ad.euReach}, ${ad.spendLow}, ${ad.spendHigh},
        ${ad.likes}, ${ad.views}, ${sql.json(ad.raw)})
      on conflict (id) do update set is_active = excluded.is_active, end_date = excluded.end_date,
        variants = greatest(ads.variants, excluded.variants), eu_reach = coalesce(excluded.eu_reach, ads.eu_reach),
        image_url = coalesce(excluded.image_url, ads.image_url), video_url = coalesce(excluded.video_url, ads.video_url),
        shop_id = coalesce(ads.shop_id, excluded.shop_id), likes = coalesce(excluded.likes, ads.likes),
        views = coalesce(excluded.views, ads.views), last_seen = now()`;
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

export async function collectGeneric(platform: "tiktok" | "google", input: Record<string, unknown>, max = 100) {
  const actor = ACTORS[platform];
  if (!actor) return { saved: 0, discovered: 0, skipped: `no ${platform} actor configured` };
  const items = await runActor<Any>(actor, input, max, PRICE_PER_RESULT[platform]);
  return saveAds(items.map((i) => normalizeGenericAd(platform, i)).filter(Boolean) as NormalizedAd[], { discover: true });
}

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
}
