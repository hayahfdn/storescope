import { sql } from "../db";

/** Compare today's snapshots with the previous one for tracked shops and write alerts. */
export async function generateAlerts() {
  let created = 0;
  const add = async (shopId: number, kind: string, message: string, data: unknown) => {
    const [dupe] = await sql`select 1 from alerts where shop_id = ${shopId} and kind = ${kind}
      and message = ${message} and created_at > now() - interval '2 days'`;
    if (dupe) return;
    await sql`insert into alerts (shop_id, kind, message, data) values (${shopId}, ${kind}, ${message}, ${sql.json(data as never)})`;
    created++;
  };
  const tracked = await sql<{ shop_id: number; domain: string }[]>`
    select t.shop_id, s.domain from tracked_shops t join shops s on s.id = t.shop_id`;
  for (const t of tracked) {
    const newProducts = await sql<{ id: string; title: string; price: string }[]>`
      select id, title, price from products where shop_id = ${t.shop_id}
      and first_seen > now() - interval '26 hours'
      and exists (select 1 from products p2 where p2.shop_id = ${t.shop_id} and p2.first_seen < now() - interval '26 hours')`;
    if (newProducts.length)
      await add(t.shop_id, "new_product",
        `${t.domain} added ${newProducts.length} product${newProducts.length > 1 ? "s" : ""}: ${newProducts.slice(0, 3).map((p) => p.title).join(", ")}`,
        newProducts.slice(0, 20));

    const priceChanges = await sql<{ title: string; old: string; new: string }[]>`
      select p.title, prev.price as old, cur.price as new
      from product_snapshots cur
      join products p on p.id = cur.product_id
      join lateral (select price from product_snapshots ps where ps.product_id = cur.product_id and ps.day < cur.day
        order by day desc limit 1) prev on true
      where p.shop_id = ${t.shop_id} and cur.day = current_date and prev.price is not null and cur.price is not null and prev.price <> cur.price`;
    for (const c of priceChanges.slice(0, 5))
      await add(t.shop_id, "price_change", `${t.domain}: "${c.title}" ${Number(c.old)} → ${Number(c.new)}`, c);

    const stock = await sql<{ title: string; now: boolean }[]>`
      select p.title, cur.available now
      from product_snapshots cur
      join products p on p.id = cur.product_id
      join lateral (select available from product_snapshots ps where ps.product_id = cur.product_id and ps.day < cur.day
        order by day desc limit 1) prev on true
      where p.shop_id = ${t.shop_id} and cur.day = current_date and prev.available is not null and cur.available is not null and prev.available <> cur.available`;
    const soldOut = stock.filter((x) => !x.now), restocked = stock.filter((x) => x.now);
    if (soldOut.length && soldOut.length <= 10)
      await add(t.shop_id, "sold_out", `${t.domain}: sold out of ${soldOut.slice(0, 3).map((x) => `"${x.title}"`).join(", ")}${soldOut.length > 3 ? ` and ${soldOut.length - 3} more` : ""}`, soldOut);
    if (restocked.length && restocked.length <= 10)
      await add(t.shop_id, "restock", `${t.domain} restocked ${restocked.slice(0, 3).map((x) => `"${x.title}"`).join(", ")}`, restocked);

    const surge = await sql<{ title: string; reviews_30d: number }[]>`
      select title, reviews_30d from products where shop_id = ${t.shop_id} and reviews_30d >= 15
      order by reviews_30d desc limit 3`;
    for (const p of surge)
      await add(t.shop_id, "review_surge", `${t.domain}: "${p.title}" is picking up reviews fast`, p);

    const [scaling] = await sql<{ n: number; copies: number }[]>`
      select count(*)::int n, coalesce(sum(variants_7d), 0)::int copies from ads
      where shop_id = ${t.shop_id} and is_active and variants_7d >= 3`;
    if (scaling.n) await add(t.shop_id, "ads_scaling", `${t.domain} is scaling ${scaling.n} ad${scaling.n > 1 ? "s" : ""} (+${scaling.copies} copies this week)`, scaling);

    const [ads] = await sql<{ n: number }[]>`
      select count(*)::int n from ads where shop_id = ${t.shop_id} and first_seen > now() - interval '26 hours'`;
    if (ads.n >= 3) await add(t.shop_id, "new_ads", `${t.domain} launched ${ads.n} new ads`, { count: ads.n });
  }
  return { created };
}
