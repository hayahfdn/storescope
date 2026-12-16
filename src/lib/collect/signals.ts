/**
 * Extra free public signals:
 *  - Shopify /meta.json: the store's own profile (country, city, ships-to countries, published product count).
 *  - Wayback Machine CDX: first time the domain was archived, a proxy for store age.
 *  - Chrome UX Report top list (via github.com/zakird/crux-top-lists): popularity bucket from real Chrome usage.
 */
import { gunzipSync, strFromU8 } from "fflate";
import { getJson, getText } from "../http";

export interface ShopMeta {
  name?: string; city?: string; province?: string; country?: string; currency?: string;
  myshopify_domain?: string; ships_to_countries?: string[]; published_products_count?: number; description?: string;
}

export async function fetchShopMeta(base: string): Promise<ShopMeta | null> {
  const j = await getJson<ShopMeta>(`${base}/meta.json`, 10_000).catch(() => null);
  return j && typeof j === "object" && (j.myshopify_domain || j.name) ? j : null;
}

/** Earliest Wayback Machine capture for a domain (YYYY-MM-DD), or null. */
export async function waybackFirstCapture(domain: string): Promise<string | null> {
  try {
    const r = await getText(`https://web.archive.org/cdx/search/cdx?url=${encodeURIComponent(domain)}&limit=1&fl=timestamp&output=json`, 12_000);
    if (r.status !== 200) return null;
    const rows = JSON.parse(r.text) as string[][];
    const ts = rows?.[1]?.[0];
    return ts && /^\d{8}/.test(ts) ? `${ts.slice(0, 4)}-${ts.slice(4, 6)}-${ts.slice(6, 8)}` : null;
  } catch {
    return null;
  }
}

/** Map of bare host -> CrUX rank bucket (1000, 5000, 10000, 50000, 100000, 500000, 1000000). */
export async function loadCruxRanks(): Promise<Map<string, number>> {
  const res = await fetch("https://raw.githubusercontent.com/zakird/crux-top-lists/main/data/global/current.csv.gz", {
    signal: AbortSignal.timeout(120_000),
  });
  if (!res.ok) throw new Error(`CrUX list HTTP ${res.status}`);
  const text = strFromU8(gunzipSync(new Uint8Array(await res.arrayBuffer())));
  const map = new Map<string, number>();
  for (const line of text.split("\n")) {
    const i = line.lastIndexOf(",");
    if (i < 0) continue;
    const rank = Number(line.slice(i + 1));
    if (!rank) continue;
    let host: string;
    try { host = new URL(line.slice(0, i)).hostname.replace(/^www\./, ""); } catch { continue; }
    const prev = map.get(host);
    if (!prev || rank < prev) map.set(host, rank);
  }
  return map;
}

/** Rough monthly visits for a CrUX bucket (sites ranked inside it, typical value). */
export const CRUX_VISITS: Record<number, number> = {
  1000: 40_000_000, 5000: 8_000_000, 10000: 4_000_000, 50000: 1_000_000, 100000: 450_000, 500000: 120_000, 1000000: 50_000,
};
/** Rough monthly visits from a Tranco rank, calibrated to the CrUX buckets above. */
export const trancoVisits = (rank: number) => 4e10 / rank;
