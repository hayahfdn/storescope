import Link from "next/link";
import { AdCard } from "@/components/AdCard";
import { ProductCard } from "@/components/ProductCard";
import { Empty, GrowthPill, PageHeader, ShopBadge, Stat } from "@/components/ui";
import { addShopAction } from "@/lib/actions";
import { ago, fmtMoney, fmtNum } from "@/lib/format";
import { listFolders, overview } from "@/lib/queries";

export default async function Home() {
  const [{ counts, growing, products, selling, ads, alerts, runs }, folders] = await Promise.all([overview(), listFolders()]);
  const lastRun = runs.reduce((m, r) => (!m || r.started_at > m ? r.started_at : m), null as Date | null);
  return (
    <>
      <PageHeader title="Overview" subtitle={lastRun ? `Last data refresh ${ago(lastRun)}` : "No data collected yet"}
        actions={<Link href="/shops" className="btn-primary">Browse shops</Link>} />

      <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-6">
        <Stat label="Shops" value={fmtNum(counts.shops)} hint={`+${counts.new_shops} this week`} />
        <Stat label="Tracked brands" value={fmtNum(counts.tracked)} />
        <Stat label="Products" value={fmtNum(counts.products)} />
        <Stat label="Ads indexed" value={fmtNum(counts.ads)} hint={`+${counts.new_ads} today`} />
        <Stat label="Active ads" value={fmtNum(counts.active_ads)} tone="mint" />
        <Stat label="Advertisers" value={fmtNum(counts.advertisers)} />
      </div>

      <form action={addShopAction} className="card mb-8 flex flex-wrap items-center gap-3 p-4">
        <div className="min-w-[240px] flex-1">
          <div className="font-display text-base font-semibold">Analyze any store</div>
          <div className="text-xs text-muted">Paste a domain to pull its catalog, best sellers, theme, apps and ads.</div>
        </div>
        <input name="domains" required placeholder="examplestore.com" className="input max-w-xs" />
        <label className="flex items-center gap-1.5 text-sm"><input type="checkbox" name="track" /> Track it</label>
        <button className="btn-signal">Analyze</button>
      </form>

      {counts.shops === 0 ? (
        <Empty title="Your database is empty">
          Add a store above, or add ad keywords in <Link href="/settings" className="text-signal underline">Data &amp; settings</Link> so
          the daily job starts discovering stores from ads.
        </Empty>
      ) : (
        <div className="space-y-10">
          <section>
            <SectionTitle title="Fastest growing shops" href="/shops?sort=growth" />
            <div className="card overflow-x-auto">
              <table className="w-full">
                <thead className="border-b border-line"><tr><th className="th">Shop</th><th className="th">Niche</th><th className="th">Growth</th><th className="th">Active ads</th><th className="th">Est. revenue/mo</th></tr></thead>
                <tbody>
                  {growing.map((s) => (
                    <tr key={s.id} className="border-b border-line last:border-0 hover:bg-paper/60">
                      <td className="td"><Link href={`/shops/${s.id}`} className="flex items-center gap-2 font-medium hover:underline"><ShopBadge domain={s.domain} />{s.name ?? s.domain}</Link></td>
                      <td className="td text-muted">{s.niche ?? "–"}</td>
                      <td className="td"><GrowthPill score={s.growth_score} /></td>
                      <td className="td">{fmtNum(s.active_ads)}</td>
                      <td className="td">{fmtMoney(s.est_monthly_revenue, s.currency)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {alerts.length > 0 && (
            <section>
              <SectionTitle title="Latest from tracked brands" href="/tracker" />
              <div className="card divide-y divide-line">
                {alerts.map((a) => (
                  <div key={a.id} className="flex items-center gap-3 px-4 py-2.5 text-sm">
                    <span className="chip bg-signal-soft text-signal">{a.kind.replace("_", " ")}</span>
                    <span className="flex-1">{a.message}</span>
                    <span className="text-xs text-muted">{ago(a.created_at)}</span>
                  </div>
                ))}
              </div>
            </section>
          )}

          {selling.length > 0 && (
            <section>
              <SectionTitle title="Selling right now (stock moving in the last 30 days)" href="/products?sort=activity" />
              <div className="grid grid-cols-2 gap-4 md:grid-cols-4">{selling.map((p) => <ProductCard key={p.id} p={p} folders={folders} />)}</div>
            </section>
          )}

          {products.length > 0 && (
            <section>
              <SectionTitle title="Winning new products (last 60 days)" href="/products?days=60" />
              <div className="grid grid-cols-2 gap-4 md:grid-cols-4">{products.map((p) => <ProductCard key={p.id} p={p} folders={folders} />)}</div>
            </section>
          )}

          {ads.length > 0 && (
            <section>
              <SectionTitle title="Ads that are scaling" href="/ads?status=active&sort=variants" />
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">{ads.map((a) => <AdCard key={a.id} ad={a} folders={folders} />)}</div>
            </section>
          )}
        </div>
      )}
    </>
  );
}

function SectionTitle({ title, href }: { title: string; href: string }) {
  return (
    <div className="mb-3 flex items-baseline justify-between">
      <h2 className="font-display text-lg font-bold">{title}</h2>
      <Link href={href} className="text-sm text-muted hover:text-ink">See all →</Link>
    </div>
  );
}
