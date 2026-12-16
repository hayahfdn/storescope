import Link from "next/link";
import { Empty, GrowthPill, PageHeader, ShopBadge } from "@/components/ui";
import { addShopAction, markAlertsSeenAction, toggleTrackAction } from "@/lib/actions";
import { ago, fmtMoney, fmtNum } from "@/lib/format";
import { tracker } from "@/lib/queries";

export const metadata = { title: "Brand tracker" };

const KIND: Record<string, string> = { new_product: "New product", price_change: "Price change", new_ads: "New ads", ad_surge: "Ad surge", sold_out: "Sold out", restock: "Restock", review_surge: "Review surge", ads_scaling: "Ads scaling" };

export default async function TrackerPage() {
  const { shops, alerts } = await tracker();
  const unseen = alerts.filter((a) => !a.seen).length;
  return (
    <>
      <PageHeader title="Brand tracker" subtitle="Daily watch on the brands you care about: products, prices, ads and traffic."
        actions={
          <form action={addShopAction} className="flex gap-2">
            <input name="domains" required placeholder="brand.com" className="input w-48" />
            <input type="hidden" name="track" value="1" />
            <button className="btn-signal">Track</button>
          </form>
        } />
      <div className="grid gap-6 lg:grid-cols-[1fr_380px]">
        <div>
          {shops.length === 0 ? <Empty title="You're not tracking any brands">Add a domain above, or press Track on any shop.</Empty> : (
            <div className="grid gap-3 sm:grid-cols-2">
              {shops.map((s) => (
                <div key={s.id} className="card p-4">
                  <div className="flex items-center gap-3">
                    <ShopBadge domain={s.domain} size={36} />
                    <Link href={`/shops/${s.id}`} className="min-w-0 flex-1">
                      <div className="truncate font-semibold hover:underline">{s.name ?? s.domain}</div>
                      <div className="text-xs text-muted">Tracking since {ago(s.added_at)}</div>
                    </Link>
                    <GrowthPill score={s.growth_score} />
                  </div>
                  <div className="mt-3 grid grid-cols-4 gap-1 rounded-lg bg-paper p-2 text-center text-sm">
                    <div><div className="text-[10px] uppercase text-muted">Active ads</div><div className="font-semibold">{s.active_ads}</div></div>
                    <div><div className="text-[10px] uppercase text-muted">New ads 7d</div><div className="font-semibold text-signal">+{s.new_ads_7d}</div></div>
                    <div><div className="text-[10px] uppercase text-muted">New products 7d</div><div className="font-semibold text-mint">+{s.new_products_7d}</div></div>
                    <div><div className="text-[10px] uppercase text-muted">Est. rev/mo</div><div className="font-semibold">{fmtMoney(s.est_monthly_revenue, s.currency)}</div></div>
                  </div>
                  <div className="mt-2 flex items-center justify-between text-xs text-muted">
                    <span>{fmtNum(s.product_count)} products · checked {ago(s.last_checked)}</span>
                    <form action={toggleTrackAction}><input type="hidden" name="shopId" value={s.id} /><button className="hover:text-signal">Stop tracking</button></form>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
        <aside className="card h-fit">
          <div className="flex items-center justify-between border-b border-line px-4 py-3">
            <h2 className="font-display font-semibold">Activity {unseen > 0 && <span className="chip ml-1 bg-signal text-white">{unseen} new</span>}</h2>
            {unseen > 0 && <form action={markAlertsSeenAction}><button className="text-xs text-muted hover:text-ink">Mark all read</button></form>}
          </div>
          {alerts.length === 0 ? <p className="p-4 text-sm text-muted">Changes to tracked brands show up here after each daily run.</p> : (
            <ul className="max-h-[70vh] divide-y divide-line overflow-y-auto">
              {alerts.map((a) => (
                <li key={a.id} className={`px-4 py-2.5 text-sm ${a.seen ? "" : "bg-signal-soft/40"}`}>
                  <div className="mb-0.5 flex items-center justify-between text-[11px]">
                    <span className="font-semibold uppercase tracking-wider text-signal">{KIND[a.kind] ?? a.kind}</span>
                    <span className="text-muted">{ago(a.created_at)}</span>
                  </div>
                  <Link href={`/shops/${a.shop_id}`} className="hover:underline">{a.message}</Link>
                </li>
              ))}
            </ul>
          )}
        </aside>
      </div>
    </>
  );
}
