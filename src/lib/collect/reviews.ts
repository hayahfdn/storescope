/**
 * Product review counts from a product page. New reviews are a strong, free sales signal: across Shopify
 * review apps roughly 1 in 30-60 orders leaves a review, so the review count's growth tracks real orders.
 * Reads JSON-LD aggregateRating first, then the markup of the common review apps.
 */
export function parseReviews(html: string): { count: number; rating: number | null } | null {
  const num = (s: string | undefined) => (s == null ? NaN : Number(String(s).replace(/[^\d.]/g, "")));
  // JSON-LD aggregateRating (Shopify Product Reviews, Judge.me, Okendo, Yotpo, Stamped all emit it).
  for (const m of html.matchAll(/"aggregateRating"\s*:\s*\{([^}]*)\}/g)) {
    const body = m[1];
    const c = num(body.match(/"(?:reviewCount|ratingCount)"\s*:\s*"?([\d.,]+)/)?.[1]);
    const r = num(body.match(/"ratingValue"\s*:\s*"?([\d.]+)/)?.[1]);
    if (c > 0) return { count: Math.round(c), rating: r > 0 && r <= 5 ? r : null };
  }
  const patterns: [RegExp, RegExp | null][] = [
    [/data-number-of-reviews=['"](\d+)/, /data-average-rating=['"]([\d.]+)/], // Judge.me
    [/class="loox-rating"[^>]*data-raters="(\d+)"/, /class="loox-rating"[^>]*data-rating="([\d.]+)"/], // Loox
    [/data-raters="(\d+)"/, /data-rating="([\d.]+)"/],
    [/data-oke-reviews-count="(\d+)"/, /data-oke-reviews-rating="([\d.]+)"/], // Okendo
    [/stamped-badge[^>]*data-rating="[\d.]+"[^>]*data-count="(\d+)"/, null], // Stamped
    [/"reviews_count"\s*:\s*(\d+)/, /"reviews_average"\s*:\s*([\d.]+)/],
    [/"rating_count"\s*:\s*"?(\d+)/, /"rating"\s*:\s*\{[^}]*"value"\s*:\s*"?([\d.]+)/], // reviews metafields
  ];
  for (const [cRe, rRe] of patterns) {
    const c = num(html.match(cRe)?.[1]);
    if (c > 0) {
      const r = rRe ? num(html.match(rRe)?.[1]) : NaN;
      return { count: Math.round(c), rating: r > 0 && r <= 5 ? r : null };
    }
  }
  return null;
}

/** Orders implied by new reviews: ~1 review per 40 orders, and the checked best sellers carry ~60% of sales. */
export const ORDERS_PER_REVIEW = 40;
export const REVIEW_COVERAGE = 0.6;
