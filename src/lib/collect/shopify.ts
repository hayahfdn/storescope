import { sql } from "../db";
import { analyzeStorefront, bestSellerHandles, classifyNiche, decode } from "../detect";
import { getJson, getText, sleep, toDomain } from "../http";
import { recordEvent } from "./events";
import { parseReviews } from "./reviews";
import { fetchShopMeta, waybackFirstCapture } from "./signals";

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
  const [shop] = await sql<{
    domain: string; store_since: string | null; tracked: boolean; reviews_due: boolean;
    theme_name: string | null; apps: string[] | null; ships_to: number | null; last_checked: Date | null; check_error: string | null;
  }[]>`
    select domain, store_since, theme_name, apps, ships_to, last_checked, check_error, exists (select 1 from tracked_shops t where t.shop_id = s.id) tracked,
      (reviews_checked is null or reviews_checked < now() - case when exists (select 1 from tracked_shops t where t.shop_id = s.id)
        then interval '20 hours' else interval '6 days' end) reviews_due
    from shops s where id = ${shopId}`;
  if (!shop) throw new Error(`shop ${shopId} not found`);
  const base = `https://${shop.domain}`;
  try {
    const home = await getText(base);
    if (home.status >= 400) throw new Error(`homepage HTTP ${home.status}`);
    const info = analyzeStorefront(home.text);
    const products = await fetchProducts(base);
    const meta = await fetchShopMeta(base);
    const isShopify = info.isShopify || products !== null || !!meta;
    const since = shop.store_since ? null : await waybackFirstCapture(shop.domain);

    let bestHandles: string[] = [];
    if (isShopify) {
      const bs = await getText(`${base}/collections/all?sort_by=best-selling`);
      if (bs.status === 200) bestHandles = bestSellerHandles(bs.text);
    }
    const rankOf = new Map(bestHandles.map((h, i) => [h, i + 1]));

    let newProducts = 0;
    const prices: number[] = [];
    if (products && products.length) {
      const prev = new Map(
        (await sql<{ id: string; updated_at: Date | null; variants_available: number | null; price: string | null; compare_at_price: string | null; available: boolean | null }[]>`
          select id::text, updated_at, variants_available, price, compare_at_price, available from products where shop_id = ${shopId}`).map((r) => [r.id, r]),
      );
      // Behaviour events need a previous scan to compare with; the first scan only sets the baseline.
      const compare = prev.size > 0;
      const ev = { launched: [] as string[], up: [] as string[], down: [] as string[], saleOn: [] as string[], saleOff: [] as string[], soldOut: [] as string[], restock: [] as string[] };
      // A product "changed" when its updated_at moved or its in-stock variant count changed since the last scan.
      // Shopify bumps updated_at on inventory changes, so this is a free, per-product sales activity signal.
      // If most of the catalog changed at once it was a bulk edit (theme/app sync), not sales, so ignore that scan.
      const changedIds = new Set<string>();
      for (const p of products) {
        const old = prev.get(String(p.id));
        if (!old) continue;
        const va = p.variants.filter((v) => v.available !== false).length;
        const moved = old.updated_at && new Date(p.updated_at).getTime() !== new Date(old.updated_at).getTime();
        if (moved || (old.variants_available != null && old.variants_available !== va)) changedIds.add(String(p.id));
      }
      const bulk = prev.size >= 15 && changedIds.size > prev.size * 0.6;
      if (bulk) changedIds.clear();
      for (const p of products) {
        const priceList = p.variants.map((v) => Number(v.price)).filter((n) => !Number.isNaN(n));
        const price = priceList.length ? Math.min(...priceList) : null;
        const cmp = p.variants.map((v) => Number(v.compare_at_price)).find((n) => n > 0) ?? null;
        const available = p.variants.some((v) => v.available !== false);
        const tags = Array.isArray(p.tags) ? p.tags : String(p.tags ?? "").split(",").map((t) => t.trim()).filter(Boolean);
        if (price != null) prices.push(price);
        if (!prev.has(String(p.id))) newProducts++;
        const variantsAvailable = p.variants.filter((v) => v.available !== false).length;
        const changed = changedIds.has(String(p.id));
        const rank = rankOf.get(p.handle.toLowerCase()) ?? null;
        const before = prev.get(String(p.id));
        if (compare) {
          const title = decode(p.title) ?? p.title;
          if (!before) ev.launched.push(title);
          else {
            const op = before.price == null ? null : Number(before.price);
            if (op != null && price != null && Math.abs(price - op) >= 0.01) (price > op ? ev.up : ev.down).push(`${title}: ${op} → ${price}`);
            const wasSale = before.compare_at_price != null && Number(before.compare_at_price) > Number(before.price ?? 0);
            const isSale = cmp != null && price != null && cmp > price;
            if (isSale && !wasSale) ev.saleOn.push(title);
            if (!isSale && wasSale) ev.saleOff.push(title);
            if (before.available === true && !available) ev.soldOut.push(title);
            if (before.available === false && available) ev.restock.push(title);
          }
        }
        await sql`
          insert into products (id, shop_id, handle, title, product_type, vendor, tags, price, compare_at_price,
            image_url, variants_count, available, published_at, created_at, updated_at, best_seller_rank, last_seen,
            variants_available, last_activity)
          values (${p.id}, ${shopId}, ${p.handle}, ${decode(p.title) ?? p.title}, ${p.product_type || null}, ${p.vendor || null},
            ${tags.slice(0, 40)}, ${price}, ${cmp}, ${p.images?.[0]?.src ?? null}, ${p.variants.length}, ${available},
            ${p.published_at}, ${p.created_at}, ${p.updated_at}, ${rank}, now(), ${variantsAvailable}, ${changed ? new Date() : null})
          on conflict (id) do update set
            title = excluded.title, product_type = excluded.product_type, tags = excluded.tags,
            price = excluded.price, compare_at_price = excluded.compare_at_price, image_url = excluded.image_url,
            variants_count = excluded.variants_count, available = excluded.available,
            updated_at = excluded.updated_at, best_seller_rank = excluded.best_seller_rank, last_seen = now(),
            variants_available = excluded.variants_available,
            last_activity = coalesce(excluded.last_activity, products.last_activity)`;
        await sql`
          insert into product_snapshots (product_id, price, best_seller_rank, available, updated_at, variants_available, changed)
          values (${p.id}, ${price}, ${rank}, ${available}, ${p.updated_at}, ${variantsAvailable}, ${changed})
          on conflict (product_id, day) do update set price = excluded.price,
            best_seller_rank = excluded.best_seller_rank, available = excluded.available, updated_at = excluded.updated_at,
            variants_available = excluded.variants_available, changed = product_snapshots.changed or excluded.changed`;
      }
      if (compare && !bulk) await recordProductEvents(shopId, ev, products.length);
    }

    // Review counts on the best sellers: tracked brands daily (top 8), others weekly (top 3).
    if (products?.length && shop.reviews_due) {
      const handles = (bestHandles.length ? bestHandles : products.map((p) => p.handle)).slice(0, shop.tracked ? 8 : 3);
      const byHandle = new Map(products.map((p) => [p.handle.toLowerCase(), p.id]));
      for (const h of handles) {
        const pid = byHandle.get(h.toLowerCase());
        if (!pid) continue;
        const page = await getText(`${base}/products/${encodeURIComponent(h)}`);
        const rv = page.status === 200 ? parseReviews(page.text) : null;
        if (rv) {
          await sql`update products set review_count = ${rv.count}, review_rating = ${rv.rating} where id = ${pid}`;
          await sql`update product_snapshots set review_count = ${rv.count} where product_id = ${pid} and day = current_date`;
        }
        await sleep(600);
      }
      await sql`update shops set reviews_checked = now() where id = ${shopId}`;
    }

    const niche = products?.length
      ? classifyNiche(products.slice(0, 120).map((p) => `${p.title} ${p.product_type} ${Array.isArray(p.tags) ? p.tags.join(" ") : p.tags}`))
      : null;
    const created = (products ?? []).map((p) => p.created_at).filter(Boolean).sort();
    const oldest = created[0] ? created[0].slice(0, 10) : null;
    const avg = prices.length ? prices.reduce((a, b) => a + b, 0) / prices.length : null;

    await sql`
      update shops set
        name = coalesce(${info.name ?? meta?.name ?? null}, name), description = coalesce(${info.description}, description),
        logo_url = coalesce(${info.logoUrl}, logo_url), is_shopify = ${isShopify},
        currency = coalesce(${meta?.currency ?? info.currency}, currency), country = coalesce(${meta?.country ?? info.country}, country),
        city = coalesce(${meta?.city ?? null}, city), myshopify_domain = coalesce(${meta?.myshopify_domain ?? null}, myshopify_domain),
        ships_to = coalesce(${meta?.ships_to_countries?.length ?? null}, ships_to),
        published_products = coalesce(${meta?.published_products_count ?? null}, published_products),
        store_since = coalesce(store_since, ${since}),
        oldest_product = coalesce(${oldest}, oldest_product),
        language = coalesce(${info.language}, language), niche = coalesce(${niche}, niche),
        theme_name = coalesce(${info.themeName}, theme_name),
        apps = ${sql.json(info.apps)}, tech = ${sql.json(info.tech)}, socials = ${sql.json(info.socials)},
        product_count = ${products?.length ?? meta?.published_products_count ?? null},
        min_price = ${prices.length ? Math.min(...prices) : null}, max_price = ${prices.length ? Math.max(...prices) : null},
        avg_price = ${avg}, last_checked = now(), check_error = null
      where id = ${shopId}`;
    const onSale = products?.length
      ? products.filter((p) => p.variants.some((v) => Number(v.compare_at_price) > Number(v.price))).length / products.length : null;
    await sql`
      insert into shop_snapshots (shop_id, product_count, avg_price, on_sale_share)
      values (${shopId}, ${products?.length ?? null}, ${avg}, ${onSale})
      on conflict (shop_id, day) do update set product_count = excluded.product_count, avg_price = excluded.avg_price,
        on_sale_share = excluded.on_sale_share`;

    // Store-level changes since the last successful scan.
    if (shop.last_checked && !shop.check_error) {
      if (info.themeName && shop.theme_name && info.themeName !== shop.theme_name)
        await recordEvent(shopId, "theme", `Changed theme: ${shop.theme_name} → ${info.themeName}`, { from: shop.theme_name, to: info.themeName });
      const oldApps = new Set(shop.apps ?? []), newApps = new Set(info.apps);
      if (oldApps.size && newApps.size) {
        const added = info.apps.filter((a) => !oldApps.has(a)), removed = [...oldApps].filter((a) => !newApps.has(a));
        // A page that failed to load scripts can look like every app vanished; skip implausible swings.
        if (added.length && added.length <= 5) await recordEvent(shopId, "app_added", `Installed ${added.join(", ")}`, added);
        if (removed.length && removed.length <= 5 && removed.length < oldApps.size) await recordEvent(shopId, "app_removed", `Removed ${removed.join(", ")}`, removed);
      }
      const ships = meta?.ships_to_countries?.length;
      if (ships && shop.ships_to && ships > shop.ships_to)
        await recordEvent(shopId, "new_markets", `Now ships to ${ships} countries (was ${shop.ships_to})`, { from: shop.ships_to, to: ships, countries: meta?.ships_to_countries });
    }

    return { domain: shop.domain, ok: true, products: products?.length ?? 0, newProducts };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await sql`update shops set last_checked = now(), check_error = ${msg} where id = ${shopId}`;
    return { domain: shop.domain, ok: false, products: 0, newProducts: 0, error: msg };
  }
}

const list = (xs: string[], n = 3) => xs.slice(0, n).map((x) => `"${x}"`).join(", ") + (xs.length > n ? ` and ${xs.length - n} more` : "");

async function recordProductEvents(
  shopId: number,
  ev: { launched: string[]; up: string[]; down: string[]; saleOn: string[]; saleOff: string[]; soldOut: string[]; restock: string[] },
  catalog: number,
) {
  if (ev.launched.length) await recordEvent(shopId, "launch", `Launched ${ev.launched.length} product${ev.launched.length > 1 ? "s" : ""}: ${list(ev.launched)}`, ev.launched.slice(0, 50));
  if (ev.up.length) await recordEvent(shopId, "price_up", `Raised prices on ${ev.up.length} product${ev.up.length > 1 ? "s" : ""}`, ev.up.slice(0, 50));
  if (ev.down.length) await recordEvent(shopId, "price_down", `Cut prices on ${ev.down.length} product${ev.down.length > 1 ? "s" : ""}`, ev.down.slice(0, 50));
  // A discount appearing on a large share of the catalog at once is a store-wide sale event.
  const wide = Math.max(5, catalog * 0.3);
  if (ev.saleOn.length >= wide) await recordEvent(shopId, "sitewide_sale", `Started a store-wide sale (${ev.saleOn.length} products discounted)`, ev.saleOn.slice(0, 50));
  else if (ev.saleOn.length) await recordEvent(shopId, "sale_start", `Discounted ${list(ev.saleOn)}`, ev.saleOn.slice(0, 50));
  if (ev.saleOff.length >= wide) await recordEvent(shopId, "sale_ended", `Ended a store-wide sale (${ev.saleOff.length} products back to full price)`, ev.saleOff.slice(0, 50));
  else if (ev.saleOff.length) await recordEvent(shopId, "sale_end", `Ended discount on ${list(ev.saleOff)}`, ev.saleOff.slice(0, 50));
  if (ev.soldOut.length) await recordEvent(shopId, "sold_out", `Sold out of ${list(ev.soldOut)}`, ev.soldOut.slice(0, 50));
  if (ev.restock.length) await recordEvent(shopId, "restock", `Restocked ${list(ev.restock)}`, ev.restock.slice(0, 50));
}
