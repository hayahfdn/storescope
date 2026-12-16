import { apiAuthorized } from "@/lib/api";
import { sql } from "@/lib/db";
import { toDomain } from "@/lib/http";
import { getShop, listAds, shopProducts } from "@/lib/queries";
import { scanShop, upsertShop } from "@/lib/collect/shopify";
import { revalidatePath } from "next/cache";
import { analyzeStorefront } from "@/lib/detect";
import { shopBehaviour } from "@/lib/behaviour";
import { collectAllForShop, computeAdMetrics } from "@/lib/collect/ads";
import { computeEstimates } from "@/lib/collect/enrich";

// Used by the browser extension: look up the store in the current tab, save it, or track it.
export const maxDuration = 300;

const cors = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, POST, OPTIONS",
  "access-control-allow-headers": "authorization, content-type",
};
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: cors });

export function OPTIONS() {
  return new Response(null, { status: 204, headers: cors });
}

/** Accepts several candidate domains (custom domain, myshopify domain) and returns the first match. */
async function findShopId(domains: string[]): Promise<number | null> {
  const list = [...new Set(domains.map((d) => toDomain(d)).filter((d): d is string => !!d))];
  if (!list.length) return null;
  const [row] = await sql<{ id: number }[]>`select id from shops where domain = any(${list}) order by id limit 1`;
  return row ? Number(row.id) : null;
}

async function payload(id: number) {
  const data = await getShop(id);
  if (!data) return { found: false };
  const [bestSellers, ads, b] = await Promise.all([
    shopProducts(id, "bestsellers", 10), listAds({ shop: id, sort: "newest" }), shopBehaviour(id).catch(() => null),
  ]);
  const [sum] = await sql`
    select count(*) filter (where start_date > current_date - 28)::int last28, count(*) filter (where is_active and variants_7d > 0)::int scaling,
      round(sum(est_impressions))::bigint impressions from ads where shop_id = ${id}`;
  const countries = await sql`
    select c k, count(*)::int n from ads, unnest(countries) c where shop_id = ${id} group by 1 order by 2 desc limit 10`;
  const behaviour = b && {
    insights: b.insights, launches: b.launches.months.map((m) => m.n),
    events: b.events.slice(0, 10).map((e) => ({ kind: e.kind, title: e.title, day: e.day })),
  };
  return {
    found: true, ...data, bestSellers, ads: { total: ads.total, rows: ads.rows.slice(0, 8) }, behaviour,
    adSummary: { ...sum, impressions: sum?.impressions ? Number(sum.impressions) : null, countries, platforms: b?.ads.platforms ?? [] },
  };
}

export async function GET(req: Request) {
  if (!apiAuthorized(req)) return json({ error: "unauthorized" }, 401);
  const domains = (new URL(req.url).searchParams.get("domain") ?? "").split(",");
  const id = await findShopId(domains);
  return json(id ? await payload(id) : { found: false });
}

export async function POST(req: Request) {
  if (!apiAuthorized(req)) return json({ error: "unauthorized" }, 401);
  const body = (await req.json().catch(() => ({}))) as { domain?: string; also?: string[]; action?: string; html?: string };
  const action = body.action ?? "save";
  // Live stack analysis for the extension: detect apps, pixels and theme from the store's homepage HTML.
  if (action === "analyze") {
    const info = analyzeStorefront(String(body.html ?? "").slice(0, 2_000_000));
    return json({ theme: info.themeName, apps: info.apps, tech: info.tech });
  }
  let id = await findShopId([body.domain ?? "", ...(body.also ?? [])]);
  if (!id) {
    if (!body.domain) return json({ error: "domain required" }, 400);
    id = await upsertShop(body.domain, "extension");
    if (!id) return json({ error: "invalid domain" }, 400);
  }
  if (action === "save" || action === "rescan") await scanShop(id).catch(() => null);
  if (action === "track") await sql`insert into tracked_shops (shop_id) values (${id}) on conflict do nothing`;
  if (action === "untrack") await sql`delete from tracked_shops where shop_id = ${id}`;
  if (action === "ads") {
    const [s] = await sql`select last_checked from shops where id = ${id}`;
    if (!s?.last_checked) await scanShop(id).catch(() => null);
    await collectAllForShop(id).catch(() => null);
    await computeAdMetrics();
    await computeEstimates().catch(() => null);
  }
  if (action === "track") {
    const [s] = await sql`select last_checked from shops where id = ${id}`;
    if (!s?.last_checked) await scanShop(id).catch(() => null);
  }
  revalidatePath("/", "layout");
  return json(await payload(id));
}
