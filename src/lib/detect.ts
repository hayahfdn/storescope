// Detects Shopify, theme, installed apps and tech from a storefront's HTML.
import { APP_SIGNATURES } from "./apps";

const TECH_SIGNATURES: [string, RegExp][] = [
  ["Meta Pixel", /connect\.facebook\.net|fbq\(/i],
  ["TikTok Pixel", /analytics\.tiktok\.com|ttq\.load/i],
  ["Google Analytics", /googletagmanager\.com\/gtag|google-analytics\.com|gtag\(/i],
  ["Google Tag Manager", /googletagmanager\.com\/gtm/i],
  ["Google Ads", /AW-\d{6,}/],
  ["Pinterest Tag", /s\.pinimg\.com\/ct|pintrk/i],
  ["Snapchat Pixel", /sc-static\.net|snaptr\(/i],
  ["Microsoft Ads", /bat\.bing\.com/i],
  ["Reddit Pixel", /redditstatic\.com\/ads|rdt\(/i],
  ["Twitter/X Pixel", /static\.ads-twitter\.com/i],
  ["LinkedIn Insight", /snap\.licdn\.com|_linkedin_partner_id/i],
  ["Quora Pixel", /a\.quora\.com\/qevents/i],
  ["Taboola Pixel", /cdn\.taboola\.com/i],
  ["Outbrain Pixel", /amplify\.outbrain\.com/i],
  ["Criteo", /static\.criteo\.net/i],
  ["AppLovin Axon", /applovin|axon\.ai/i],
  ["Shop Pay", /shop-pay|shopify-pay|ShopifyPay/i],
  ["Apple Pay", /apple-pay|ApplePay/i],
  ["Google Pay", /google-pay|GooglePay/i],
  ["Stripe", /js\.stripe\.com/i],
  ["PayPal", /paypal/i],
];

export interface StorefrontInfo {
  isShopify: boolean;
  name: string | null;
  description: string | null;
  logoUrl: string | null;
  themeName: string | null;
  currency: string | null;
  country: string | null;
  language: string | null;
  apps: string[];
  tech: string[];
  socials: Record<string, string>;
}

function meta(html: string, prop: string): string | null {
  const re = new RegExp(`<meta[^>]+(?:property|name)=["']${prop}["'][^>]*content=["']([^"']*)["']`, "i");
  const re2 = new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]*(?:property|name)=["']${prop}["']`, "i");
  return decode((html.match(re) ?? html.match(re2))?.[1] ?? null);
}

export function decode(s: string | null): string | null {
  if (s == null) return null;
  return s
    .replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;|&#x27;/g, "'")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, " ").trim();
}

export function analyzeStorefront(html: string): StorefrontInfo {
  const isShopify = /cdn\.shopify\.com|Shopify\.shop\s*=|shopify-features|myshopify\.com/i.test(html);
  const theme =
    html.match(/Shopify\.theme\s*=\s*\{[^}]*?"name"\s*:\s*"([^"]+)"/)?.[1] ??
    html.match(/"theme_name"\s*:\s*"([^"]+)"/)?.[1] ??
    html.match(/theme_store_id[^}]*?"name"\s*:\s*"([^"]+)"/)?.[1] ??
    null;
  const currency =
    html.match(/Shopify\.currency\s*=\s*\{[^}]*?"active"\s*:\s*"([A-Z]{3})"/)?.[1] ??
    meta(html, "og:price:currency");
  const country = html.match(/Shopify\.country\s*=\s*"([A-Z]{2})"/)?.[1] ?? null;
  const language =
    html.match(/Shopify\.locale\s*=\s*"([a-zA-Z-]+)"/)?.[1] ?? html.match(/<html[^>]+lang=["']([a-zA-Z-]+)/i)?.[1] ?? null;
  const title = decode(html.match(/<title[^>]*>([^<]*)<\/title>/i)?.[1] ?? null);
  const name = meta(html, "og:site_name") ?? title?.split(/[|–—-]/)[0]?.trim() ?? null;

  const apps = APP_SIGNATURES.filter(([, re]) => re.test(html)).map(([n]) => n);
  const tech = TECH_SIGNATURES.filter(([, re]) => re.test(html)).map(([n]) => n);

  const socials: Record<string, string> = {};
  const socialRes: [string, RegExp][] = [
    ["facebook", /https?:\/\/(?:www\.)?facebook\.com\/[A-Za-z0-9_.\-]+/],
    ["instagram", /https?:\/\/(?:www\.)?instagram\.com\/[A-Za-z0-9_.\-]+/],
    ["tiktok", /https?:\/\/(?:www\.)?tiktok\.com\/@[A-Za-z0-9_.\-]+/],
    ["youtube", /https?:\/\/(?:www\.)?youtube\.com\/(?:@|c\/|channel\/)[A-Za-z0-9_.\-]+/],
    ["pinterest", /https?:\/\/(?:www\.)?pinterest\.[a-z.]+\/[A-Za-z0-9_.\-]+/],
  ];
  for (const [k, re] of socialRes) {
    const m = html.match(re)?.[0];
    if (m && !/sharer|share\.php|intent|plugins|tr\?/.test(m)) socials[k] = m;
  }

  return {
    isShopify,
    name,
    description: meta(html, "og:description") ?? meta(html, "description"),
    logoUrl: meta(html, "og:image"),
    themeName: theme,
    currency: currency ?? null,
    country,
    language,
    apps,
    tech,
    socials,
  };
}

/** Product handles in the order the store lists them on its best-selling collection page. */
export function bestSellerHandles(html: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const m of html.matchAll(/href=["'](?:https?:\/\/[^"']+)?(?:\/[a-z]{2}(?:-[a-z]{2})?)?(?:\/collections\/[^/"']+)?\/products\/([a-z0-9\-_%]+)/gi)) {
    const h = decodeURIComponent(m[1].toLowerCase());
    if (!seen.has(h)) {
      seen.add(h);
      out.push(h);
    }
  }
  return out;
}

const NICHES: [string, RegExp][] = [
  ["Beauty & Skincare", /\b(skin ?care|serum|moisturi[sz]er|cleanser|makeup|mascara|lipstick|lash|cosmetic|beauty|face mask|sunscreen|toner|retinol)\b/i],
  ["Hair care", /\b(hair|shampoo|conditioner|wig|scalp|curl)\b/i],
  ["Fashion & Apparel", /\b(dress|shirt|t-shirt|tee|hoodie|jacket|jeans|pants|leggings|skirt|sweater|apparel|clothing|swimwear|bikini|lingerie|bra|socks)\b/i],
  ["Shoes", /\b(shoe|sneaker|boot|sandal|heel|loafer|slipper)s?\b/i],
  ["Jewelry & Watches", /\b(jewel|necklace|bracelet|ring|earring|pendant|watch(es)?|charm)\b/i],
  ["Bags & Accessories", /\b(bag|backpack|wallet|purse|tote|sunglasses|belt|hat|cap|scarf)s?\b/i],
  ["Health & Supplements", /\b(supplement|vitamin|protein|collagen|probiotic|gummies|capsule|wellness|detox|creatine)\b/i],
  ["Fitness & Sports", /\b(fitness|gym|workout|yoga|resistance band|dumbbell|training|running|cycling|golf)\b/i],
  ["Home & Decor", /\b(decor|pillow|blanket|rug|lamp|candle|vase|wall art|curtain|bedding|sheet|towel|furniture)\b/i],
  ["Kitchen", /\b(kitchen|cookware|pan|knife|knives|mug|cup|bottle|blender|coffee|tea)\b/i],
  ["Pets", /\b(dog|cat|pet|puppy|kitten|leash|collar|litter)s?\b/i],
  ["Baby & Kids", /\b(baby|kids?|toddler|infant|nursery|children)\b/i],
  ["Toys & Games", /\b(toy|puzzle|game|lego|plush|doll)s?\b/i],
  ["Electronics & Gadgets", /\b(phone|charger|cable|earbuds|headphone|speaker|led|gadget|camera|drone|smart|usb|magsafe)\b/i],
  ["Outdoor & Garden", /\b(garden|outdoor|camping|hiking|tent|plant|grill|bbq)\b/i],
  ["Automotive", /\b(car|auto|vehicle|motorcycle|truck)\b/i],
  ["Food & Drink", /\b(snack|chocolate|candy|sauce|spice|wine|beer|food|drink|matcha)\b/i],
];

/** Pick the dominant niche from product titles, types and tags. */
export function classifyNiche(texts: string[]): string | null {
  const score = new Map<string, number>();
  for (const t of texts) {
    for (const [niche, re] of NICHES) if (re.test(t)) score.set(niche, (score.get(niche) ?? 0) + 1);
  }
  let best: string | null = null;
  let bestN = 0;
  for (const [n, s] of score) if (s > bestN) { best = n; bestN = s; }
  return bestN >= 2 || (texts.length < 4 && bestN >= 1) ? best : null;
}
