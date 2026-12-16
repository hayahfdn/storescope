import { apiAuthorized } from "@/lib/api";
import { sql } from "@/lib/db";
import { toDomain } from "@/lib/http";
import { getShop, listAds, shopProducts } from "@/lib/queries";
import { scanShop, upsertShop } from "@/lib/collect/shopify";
import { revalidatePath } from "next/cache";

// Used by the browser extension: look up the store in the current tab, save it, or track it.
export const maxDuration = 60;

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
  const [bestSellers, ads] = await Promise.all([shopProducts(id, "bestsellers", 10), listAds({ shop: id, sort: "newest" })]);
  return { found: true, ...data, bestSellers, ads: { total: ads.total, rows: ads.rows.slice(0, 8) } };
}

export async function GET(req: Request) {
  if (!apiAuthorized(req)) return json({ error: "unauthorized" }, 401);
  const domains = (new URL(req.url).searchParams.get("domain") ?? "").split(",");
  const id = await findShopId(domains);
  return json(id ? await payload(id) : { found: false });
}

export async function POST(req: Request) {
  if (!apiAuthorized(req)) return json({ error: "unauthorized" }, 401);
  const body = (await req.json().catch(() => ({}))) as { domain?: string; also?: string[]; action?: string };
  const action = body.action ?? "save";
  let id = await findShopId([body.domain ?? "", ...(body.also ?? [])]);
  if (!id) {
    if (!body.domain) return json({ error: "domain required" }, 400);
    id = await upsertShop(body.domain, "extension");
    if (!id) return json({ error: "invalid domain" }, 400);
  }
  if (action === "save" || action === "rescan") await scanShop(id).catch(() => null);
  if (action === "track") await sql`insert into tracked_shops (shop_id) values (${id}) on conflict do nothing`;
  if (action === "untrack") await sql`delete from tracked_shops where shop_id = ${id}`;
  if (action === "track") {
    const [s] = await sql`select last_checked from shops where id = ${id}`;
    if (!s?.last_checked) await scanShop(id).catch(() => null);
  }
  revalidatePath("/", "layout");
  return json(await payload(id));
}
