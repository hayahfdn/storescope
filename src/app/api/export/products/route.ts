import { sql } from "@/lib/db";
import { getJson, toDomain } from "@/lib/http";

const esc = (v: unknown) => {
  const s = v == null ? "" : v instanceof Date ? v.toISOString() : Array.isArray(v) ? v.join(", ") : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const csv = (rows: Record<string, unknown>[], cols: string[]) =>
  [cols.join(","), ...rows.map((r) => cols.map((c) => esc(r[c])).join(","))].join("\n");

/* eslint-disable @typescript-eslint/no-explicit-any */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const shopId = url.searchParams.get("shop");
  if (shopId) {
    const rows = await sql<any[]>`
      select p.title, p.handle, p.product_type, p.vendor, p.price, p.compare_at_price, p.best_seller_rank,
        p.est_monthly_revenue, p.est_monthly_units, p.ad_count, p.published_at, p.tags, p.image_url,
        'https://' || s.domain || '/products/' || p.handle as url
      from products p join shops s on s.id = p.shop_id where p.shop_id = ${Number(shopId)} order by p.best_seller_rank nulls last`;
    return new Response(csv(rows, Object.keys(rows[0] ?? { title: 1 })), {
      headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="products-${shopId}.csv"` },
    });
  }
  const domain = toDomain(url.searchParams.get("domain"));
  if (!domain) return new Response("Missing domain", { status: 400 });
  const rows: Record<string, unknown>[] = [];
  for (let page = 1; page <= 8; page++) {
    const j = await getJson<{ products: any[] }>(`https://${domain}/products.json?limit=250&page=${page}`);
    if (!j?.products?.length) break;
    for (const p of j.products)
      for (const v of p.variants)
        rows.push({
          title: p.title, handle: p.handle, variant: v.title, sku: v.sku, price: v.price, compare_at_price: v.compare_at_price,
          available: v.available, product_type: p.product_type, vendor: p.vendor, tags: p.tags,
          published_at: p.published_at, image: p.images?.[0]?.src, url: `https://${domain}/products/${p.handle}`,
        });
    if (j.products.length < 250) break;
  }
  if (!rows.length) return new Response("This store does not expose a public Shopify product feed.", { status: 404 });
  return new Response(csv(rows, Object.keys(rows[0])), {
    headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="${domain}-products.csv"` },
  });
}
