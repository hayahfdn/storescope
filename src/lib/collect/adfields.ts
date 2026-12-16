/**
 * Pulls the transparency fields every ad library publishes (under different names) out of a raw item:
 * impression and reach ranges, spend ranges, per-country reach, age/gender breakdowns and targeting.
 * It walks the whole object, so new or nested field names from a source are still picked up.
 */
type Any = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const UNIT: Record<string, number> = { k: 1e3, m: 1e6, b: 1e9 };
function parseNum(s: string): number | null {
  const m = s.trim().toLowerCase().replace(/,/g, "").match(/^([\d.]+)\s*([kmb])?/);
  if (!m) return null;
  return Number(m[1]) * (m[2] ? UNIT[m[2]] : 1);
}
/** "10K-100K", "<1K", "1M+", "≥1,000", {lower_bound, upper_bound}, {min,max} or a number → [low, high]. */
export function parseRange(v: unknown): [number | null, number | null] | null {
  if (v == null || v === "") return null;
  if (typeof v === "number") return [v, v];
  if (typeof v === "object") {
    const o = v as Any;
    const lo = o.lower_bound ?? o.lowerBound ?? o.min ?? o.from ?? o.low ?? o.lower;
    const hi = o.upper_bound ?? o.upperBound ?? o.max ?? o.to ?? o.high ?? o.upper;
    if (lo == null && hi == null) return null;
    return [lo == null ? null : Number(lo), hi == null ? null : Number(hi)];
  }
  const s = String(v).trim();
  if (/^[<≤]/.test(s)) { const n = parseNum(s.slice(1)); return n == null ? null : [0, n]; }
  if (/^[>≥]/.test(s) || /\+$/.test(s)) { const n = parseNum(s.replace(/^[>≥]=?|\+$/g, "")); return n == null ? null : [n, null]; }
  const parts = s.split(/\s*(?:-|–|to)\s*/);
  if (parts.length === 2) { const a = parseNum(parts[0]), b = parseNum(parts[1]); if (a != null || b != null) return [a, b]; }
  const n = parseNum(s);
  return n == null ? null : [n, n];
}
const mid = (r: [number | null, number | null] | null) => {
  if (!r) return null;
  const [a, b] = r;
  if (a != null && b != null) return (a + b) / 2;
  if (b != null) return b / 2;
  return a != null ? a * 1.5 : null;
};

const COUNTRY_KEY = /^(country|country_code|countryCode|region|regionCode|region_code|location|code|name)$/;
const VALUE_KEY = /reach|impression|users|count|value|percentage|percent|share|total/i;

export interface AdFields {
  impressions: [number | null, number | null] | null;
  reach: number | null;
  spend: [number | null, number | null] | null;
  currency: string | null;
  countryReach: Record<string, number> | null;
  demographics: Any[] | null;
  targeting: Any | null;
  countries: string[];
  lastShown: string | null;
}

export function extractAdFields(raw: Any): AdFields {
  const out: AdFields = { impressions: null, reach: null, spend: null, currency: null, countryReach: null, demographics: null, targeting: null, countries: [], lastShown: null };
  const countries: Record<string, number> = {};
  const seen = new Set<unknown>();
  const walk = (v: unknown, key: string, depth: number) => {
    if (v == null || depth > 6 || seen.has(v)) return;
    if (typeof v === "object") seen.add(v);
    const k = key.toLowerCase();
    if (Array.isArray(v)) {
      // Per-country rows: [{country: "DE", reach: 1200}, …] or [{regionCode, impressions: {lowerBound…}}]
      const rows = v.filter((x) => x && typeof x === "object") as Any[];
      if (rows.length && rows.every((r) => Object.keys(r).some((kk) => COUNTRY_KEY.test(kk)))) {
        for (const r of rows) {
          const ck = Object.keys(r).find((kk) => COUNTRY_KEY.test(kk) && typeof r[kk] === "string" && r[kk].length <= 3);
          if (!ck) continue;
          const code = String(r[ck]).toUpperCase();
          const vk = Object.keys(r).find((kk) => VALUE_KEY.test(kk) && kk !== ck);
          const val = vk ? mid(parseRange(r[vk])) : null;
          if (val != null) countries[code] = (countries[code] ?? 0) + val;
          else if (!(code in countries)) countries[code] = 0;
          if (/age|gender/i.test(JSON.stringify(Object.keys(r)))) (out.demographics ??= []).push(r);
        }
      }
      if (/age.*gender|gender.*age|demograph/.test(k) && rows.length) out.demographics = rows.slice(0, 60);
      v.forEach((x) => walk(x, key, depth + 1));
      return;
    }
    if (typeof v === "object") {
      const o = v as Any;
      if (/impression/.test(k) && !out.impressions) out.impressions = parseRange(o);
      if (/spend/.test(k) && !out.spend) { out.spend = parseRange(o); out.currency ??= o.currency ?? null; }
      if (/^(targeting|target_audience|audience|targetings)$/.test(k)) out.targeting ??= o;
      for (const [kk, vv] of Object.entries(o)) walk(vv, kk, depth + 1);
      return;
    }
    // Scalars
    if (/impressions?(_text|_range|_total|count)?$|^impressions|views_range/.test(k) && !out.impressions) out.impressions = parseRange(v);
    else if (/(eu_total_reach|total_reach|unique_users|users_seen|reach_estimate|reach$|euusercount)/.test(k) && out.reach == null) out.reach = mid(parseRange(v));
    else if (/^spend(_range|_text)?$/.test(k) && !out.spend) out.spend = parseRange(v);
    else if (/currency/.test(k) && typeof v === "string" && v.length === 3) out.currency ??= v.toUpperCase();
    else if (/(last_?shown|lastshown|last_seen_date|end_?date)/.test(k) && !out.lastShown) out.lastShown = String(v);
  };
  walk(raw, "", 0);
  const codes = Object.keys(countries).filter((c) => /^[A-Z]{2}$/.test(c));
  if (codes.length) {
    out.countries = codes;
    if (codes.some((c) => countries[c] > 0)) out.countryReach = Object.fromEntries(codes.map((c) => [c, Math.round(countries[c])]));
  }
  return out;
}

/** Typical CPMs (USD per 1,000 impressions) for e-commerce, used only when no spend is published. */
export const CPM: Record<string, number> = { meta: 11, tiktok: 7, google: 5, youtube: 9, snap: 6, linkedin: 35, pinterest: 6 };
