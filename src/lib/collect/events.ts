import { sql } from "../db";

export type EventKind =
  | "launch" | "price_up" | "price_down" | "sale_start" | "sale_end" | "sitewide_sale" | "sale_ended"
  | "sold_out" | "restock" | "theme" | "app_added" | "app_removed" | "new_markets" | "ad_burst" | "ads_paused" | "new_platform";

/** Record one behaviour event; the same event on the same day is stored once. */
export async function recordEvent(shopId: number, kind: EventKind, title: string, detail?: unknown) {
  await sql`
    insert into store_events (shop_id, kind, title, detail)
    values (${shopId}, ${kind}, ${title.slice(0, 300)}, ${detail == null ? null : sql.json(detail as never)})
    on conflict (shop_id, day, kind, title) do nothing`;
}

/** Ad behaviour events, from the ads table: bursts of new ads, mass pauses, first ads on a new platform. */
export async function recordAdEvents() {
  const bursts = await sql<{ shop_id: number; n: number; platforms: string[] }[]>`
    select shop_id, count(*)::int n, array_agg(distinct platform) platforms from ads
    where shop_id is not null and first_seen > now() - interval '26 hours'
      and (start_date is null or start_date >= current_date - 3)
    group by 1 having count(*) >= 3`;
  for (const b of bursts) await recordEvent(b.shop_id, "ad_burst", `Launched ${b.n} new ads`, b);

  const paused = await sql<{ shop_id: number; n: number }[]>`
    select shop_id, count(*)::int n from ads
    where shop_id is not null and not is_active and last_seen between now() - interval '6 days' and now() - interval '4 days'
    group by 1 having count(*) >= 5`;
  for (const p of paused) await recordEvent(p.shop_id, "ads_paused", `Stopped ${p.n} ads`, p);

  const newPlatforms = await sql<{ shop_id: number; platform: string }[]>`
    select shop_id, platform from ads where shop_id is not null group by 1, 2
    having min(first_seen) > now() - interval '26 hours'
      and exists (select 1 from ads a2 where a2.shop_id = ads.shop_id and a2.first_seen < now() - interval '26 hours')`;
  for (const p of newPlatforms) await recordEvent(p.shop_id, "new_platform", `Started advertising on ${p.platform}`, p);
  return { bursts: bursts.length, paused: paused.length, newPlatforms: newPlatforms.length };
}
