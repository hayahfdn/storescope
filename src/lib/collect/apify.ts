import { sql } from "../db";

// Tolerate common paste mistakes: surrounding spaces/quotes, a "Bearer " prefix, or "APIFY_TOKEN=" prefix.
const TOKEN = (process.env.APIFY_TOKEN ?? "").trim().replace(/^APIFY_TOKEN\s*=\s*/i, "").replace(/^bearer\s+/i, "").replace(/^["']|["']$/g, "").trim() || undefined;

/** Checks the token without spending anything. */
export async function apifyStatus(): Promise<"ok" | "missing" | "invalid" | "unreachable"> {
  if (!TOKEN) return "missing";
  try {
    const r = await fetch("https://api.apify.com/v2/users/me", { headers: { authorization: `Bearer ${TOKEN}` }, signal: AbortSignal.timeout(10_000) });
    return r.ok ? "ok" : r.status === 401 || r.status === 403 ? "invalid" : "unreachable";
  } catch { return "unreachable"; }
}
/** Hard monthly ceiling for Apify spend. Free plan includes $5 of credit. */
const MONTHLY_CAP = Number(process.env.APIFY_MONTHLY_USD ?? 4.5);

/** Apify actors per ad library. Override any with an env var. Snap uses its free official API instead. */
export const ACTORS = {
  meta: process.env.APIFY_META_ACTOR ?? "harshmaur/facebook-ads-library-scraper",
  tiktok: process.env.APIFY_TIKTOK_ACTOR ?? "aurelix/tiktok-ads-library-scraper",
  google: process.env.APIFY_GOOGLE_ACTOR ?? "dltik/google-ads-transparency", // Search, Display and YouTube
  linkedin: process.env.APIFY_LINKEDIN_ACTOR ?? "azzouzana/linkedin-ads-library-scraper",
  pinterest: process.env.APIFY_PINTEREST_ACTOR ?? "automation-lab/pinterest-ads-library-scraper",
};
/** Approximate price per result (USD), used to budget before each run. */
export const PRICE_PER_RESULT = {
  meta: Number(process.env.APIFY_META_PRICE ?? 0.0005),
  tiktok: Number(process.env.APIFY_TIKTOK_PRICE ?? 0.0014),
  google: Number(process.env.APIFY_GOOGLE_PRICE ?? 0.0008),
  linkedin: Number(process.env.APIFY_LINKEDIN_PRICE ?? 0.0005),
  pinterest: Number(process.env.APIFY_PINTEREST_PRICE ?? 0.0005),
};

const month = () => new Date().toISOString().slice(0, 7);

export async function budgetLeft(): Promise<number> {
  const [r] = await sql<{ apify_usd: string }[]>`select apify_usd from api_usage where month = ${month()}`;
  return MONTHLY_CAP - Number(r?.apify_usd ?? 0);
}

async function recordSpend(results: number, usd: number) {
  await sql`
    insert into api_usage (month, apify_results, apify_usd) values (${month()}, ${results}, ${usd})
    on conflict (month) do update set apify_results = api_usage.apify_results + ${results},
      apify_usd = api_usage.apify_usd + ${usd}`;
}

/**
 * Run an Apify actor synchronously and return its dataset items.
 * maxItems caps how many results we pay for; the call is skipped if the budget is spent.
 */
export async function runActor<T = Record<string, unknown>>(
  actor: string, input: Record<string, unknown>, maxItems: number, pricePerItem: number,
): Promise<T[]> {
  if (!TOKEN) throw new Error("APIFY_TOKEN is not set");
  if (!actor) throw new Error("No Apify actor configured");
  const left = await budgetLeft();
  const affordable = Math.floor(left / pricePerItem);
  const cap = Math.min(maxItems, affordable);
  if (cap < 10) {
    console.log(`[apify] monthly budget reached ($${left.toFixed(2)} left), skipping ${actor}`);
    return [];
  }
  const id = actor.replace("/", "~");
  const url =
    `https://api.apify.com/v2/acts/${id}/run-sync-get-dataset-items?` +
    `maxItems=${cap}&maxTotalChargeUsd=${(cap * pricePerItem + 0.01).toFixed(2)}&timeout=280&clean=true`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${TOKEN}` },
    body: JSON.stringify(input),
    signal: AbortSignal.timeout(300_000),
  });
  if (!res.ok) throw new Error(`Apify ${actor} HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const items = ((await res.json()) as T[]).slice(0, cap);
  await recordSpend(items.length, items.length * pricePerItem + 0.005); // + typical per-run start fee
  return items;
}
