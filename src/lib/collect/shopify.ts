import { sql } from "../db";
import { analyzeStorefront, bestSellerHandles, classifyNiche, decode } from "../detect";
import { getJson, getText, sleep, toDomain } from "../http";

interface ShopifyVariant { price: string; compare_at_price: string | null; available?: boolean }
interface ShopifyProduct {
  id: number; title: string; handle: string; vendor: string; product_type: string;
  tags: string[] | string; published_at: string; created_at: string; updated_at: string;
  variants: ShopifyVariant[]; images: { src: string }[];
}

const MAX_PAGES = Number(process.env.SHOPIFY_MAX_PAGES ?? 4); // 250 products per page

async function fetchProducts(base: string): Promise<ShopifyProduct[] | null> {
  const all: ShopifyProduct[] = [];
  for (let page = 1; page <= MAX_PAGES; page++) {
    const j = await getJson<{ products: ShopifyProduct[] }>(`${base}/products.json?limit=250&page=${page}`);
    if (!j || !Array.isArray(j.products)) return page === 1 ? null : all;
    all.push(...j.products);
    if (j.products.length < 250) break;
    await sleep(800);
  }
  return all;
}

/** Add a shop by domain or URL. Returns its id. */
export async function upsertShop(input: string, source = "manual"): Promise<number | null> {
  const domain = toDomain(input);
  if (!domain) return null;
  const [row] = await sql<{ id: number }[]>`
    insert into shops (domain, source) values (${domain}, ${source})
    on conflict (domain) do update set domain = excluded.domain
    returning id`;
  return Number(row.id);
}

export interface ScanResult { domain: string; ok: boolean; products: number; newProducts: number; error?: string }

/** Fetch storefront + catalog + best-seller order for one shop and store everything. */
export async function scanShop(shopId: number): Promise<ScanResult> {
  const [shop] = await sql<{ domain: string }[]>`select domain from shops where id = ${shopId}`;
  if (!shop) throw new Error(`shop ${shopId} not found`);
  const base = `https://${shop.domain}`;
  try {
    const home = await getText(base);
    if (home.status >= 400) throw new Error(`homepage HTTP ${home.status}`);
    const info = analyzeStorefront(home.text);
    const products = await fetchProducts(base);
    const isShopify = info.isShopify || products !== null;

    let bestHandles: string[] = [];
    if (isShopify) {
      const bs = await getText(`${base}/collections/all?sort_by=best-selling`);
      if (bs.status === 200) bestHandles = bestSellerHandles(bs.text);
    }
    const rankOf = new Map(bestHandles.map((h, i) => [h, i + 1]));

    let newProducts = 0;
    const prices: number[] = [];
    if (products && products.length) {
      const known = new Set(
        (await sql<{ id: string }[]>`select id::text from products where shop_id = ${shopId}`).map((r) => r.id),
      );
      for (const p of products) {
        const priceList = p.variants.map((v) => Number(v.price)).filter((n) => !Number.isNaN(n));
        const price = priceList.length ? Math.min(...priceList) : null;
        const cmp = p.variants.map((v) => Number(v.compare_at_price)).find((n) => n > 0) ?? null;
        const available = p.variants.some((v) => v.available !== false);
        const tags = Array.isArray(p.tags) ? p.tags : String(p.tags ?? "").split(",").map((t) => t.trim()).filter(Boolean);
        if (price != null) prices.push(price);
        if (!known.has(String(p.id))) newProducts++;
        const rank = rankOf.get(p.handle.toLowerCase()) ?? null;
        await sql`
          insert into products (id, shop_id, handle, title, product_type, vendor, tags, price, compare_at_price,
            image_url, variants_count, available, published_at, created_at, updated_at, best_seller_rank, last_seen)
          values (${p.id}, ${shopId}, ${p.handle}, ${decode(p.title) ?? p.title}, ${p.product_type || null}, ${p.vendor || null},
            ${tags.slice(0, 40)}, ${price}, ${cmp}, ${p.images?.[0]?.src ?? null}, ${p.variants.length}, ${available},
            ${p.published_at}, ${p.created_at}, ${p.updated_at}, ${rank}, now())
          on conflict (id) do update set
            title = excluded.title, product_type = excluded.product_type, tags = excluded.tags,
            price = excluded.price, compare_at_price = excluded.compare_at_price, image_url = excluded.image_url,
            variants_count = excluded.variants_count, available = excluded.available,
            updated_at = excluded.updated_at, best_seller_rank = excluded.best_seller_rank, last_seen = now()`;
        await sql`
          insert into product_snapshots (product_id, price, best_seller_rank, available)
          values (${p.id}, ${price}, ${rank}, ${available})
          on conflict (product_id, day) do update set price = excluded.price,
            best_seller_rank = excluded.best_seller_rank, available = excluded.available`;
      }
    }

    const niche = products?.length
      ? classifyNiche(products.slice(0, 120).map((p) => `${p.title} ${p.product_type} ${Array.isArray(p.tags) ? p.tags.join(" ") : p.tags}`))
      : null;
    const avg = prices.length ? prices.reduce((a, b) => a + b, 0) / prices.length : null;

    await sql`
      update shops set
        name = coalesce(${info.name}, name), description = coalesce(${info.description}, description),
        logo_url = coalesce(${info.logoUrl}, logo_url), is_shopify = ${isShopify},
        currency = coalesce(${info.currency}, currency), country = coalesce(${info.country}, country),
        language = coalesce(${info.language}, language), niche = coalesce(${niche}, niche),
        theme_name = coalesce(${info.themeName}, theme_name),
        apps = ${sql.json(info.apps)}, tech = ${sql.json(info.tech)}, socials = ${sql.json(info.socials)},
        product_count = ${products?.length ?? null},
        min_price = ${prices.length ? Math.min(...prices) : null}, max_price = ${prices.length ? Math.max(...prices) : null},
        avg_price = ${avg}, last_checked = now(), check_error = null
      where id = ${shopId}`;
    await sql`
      insert into shop_snapshots (shop_id, product_count, avg_price)
      values (${shopId}, ${products?.length ?? null}, ${avg})
      on conflict (shop_id, day) do update set product_count = excluded.product_count, avg_price = excluded.avg_price`;

    return { domain: shop.domain, ok: true, products: products?.length ?? 0, newProducts };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await sql`update shops set last_checked = now(), check_error = ${msg} where id = ${shopId}`;
    return { domain: shop.domain, ok: false, products: 0, newProducts: 0, error: msg };
  }
}
