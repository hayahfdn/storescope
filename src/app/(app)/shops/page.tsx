import Link from "next/link";
import { Empty, Field, FilterBar, GrowthPill, PageHeader, Pagination, Select, ShopBadge } from "@/components/ui";
import { addShopAction, toggleTrackAction } from "@/lib/actions";
import { ago, fmtMoney, fmtNum, sp, spNum, trafficTier, withParams, type SP } from "@/lib/format";
import { facets, listShops } from "@/lib/queries";

export const metadata = { title: "Shops" };

export default async function ShopsPage({ searchParams }: PageProps<"/shops">) {
  const params = (await searchParams) as SP;
  const [{ rows, total, page }, f] = await Promise.all([
    listShops({
      q: sp(params, "q"), niche: sp(params, "niche"), country: sp(params, "country"), currency: sp(params, "currency"),
      theme: sp(params, "theme"), app: sp(params, "app"), minAds: spNum(params, "minAds"),
      minProducts: spNum(params, "minProducts"), maxProducts: spNum(params, "maxProducts"),
      minPrice: spNum(params, "minPrice"), maxPrice: spNum(params, "maxPrice"), traffic: sp(params, "traffic"),
      added: spNum(params, "added"), sort: sp(params, "sort"), page: spNum(params, "page"),
    }),
    facets(),
  ]);
  return (
    <>
      <PageHeader title="Shops" subtitle={`${fmtNum(total)} Shopify stores match`}
        actions={
          <details className="relative">
            <summary className="btn-signal list-none">+ Add shops</summary>
            <form action={addShopAction} className="card absolute right-0 z-20 mt-1 w-80 space-y-2 p-3 shadow-lg">
              <textarea name="domains" rows={4} required placeholder={"one domain per line\nstore-one.com\nstore-two.com"} className="input" />
              <label className="flex items-center gap-1.5 text-sm"><input type="checkbox" name="track" /> Track these brands</label>
              <button className="btn-primary w-full">Add</button>
              <p className="text-[11px] text-muted">Up to 3 are analyzed right away; bigger lists are picked up by the next daily run.</p>
            </form>
          </details>
        } />
      <FilterBar reset="/shops">
        <Field label="Search" wide><input name="q" defaultValue={sp(params, "q")} placeholder="Name, domain or keyword" className="input" /></Field>
        <Field label="Niche"><Select name="niche" value={sp(params, "niche")} options={f.niches.map((n) => [n.v, `${n.v} (${n.n})`])} /></Field>
        <Field label="Country"><Select name="country" value={sp(params, "country")} options={f.countries.map((n) => [n.v, `${n.v} (${n.n})`])} /></Field>
        <Field label="Currency"><Select name="currency" value={sp(params, "currency")} options={f.currencies.map((n) => n.v)} /></Field>
        <Field label="Traffic"><Select name="traffic" value={sp(params, "traffic")} options={[["vhigh", "Very high"], ["high", "High+"], ["medium", "Medium+"], ["low", "In top 1M"]]} /></Field>
        <Field label="Min active ads"><input name="minAds" type="number" min={0} defaultValue={sp(params, "minAds")} className="input" /></Field>
        <Field label="Uses app"><Select name="app" value={sp(params, "app")} options={f.apps.map((n) => n.v)} /></Field>
        <Field label="Theme"><input name="theme" defaultValue={sp(params, "theme")} placeholder="Dawn…" className="input" /></Field>
        <Field label="Products min"><input name="minProducts" type="number" min={0} defaultValue={sp(params, "minProducts")} className="input" /></Field>
        <Field label="Products max"><input name="maxProducts" type="number" min={0} defaultValue={sp(params, "maxProducts")} className="input" /></Field>
        <Field label="Avg price min"><input name="minPrice" type="number" min={0} defaultValue={sp(params, "minPrice")} className="input" /></Field>
        <Field label="Avg price max"><input name="maxPrice" type="number" min={0} defaultValue={sp(params, "maxPrice")} className="input" /></Field>
        <Field label="Added"><Select name="added" value={sp(params, "added")} options={[["1", "Last 24h"], ["7", "Last 7 days"], ["30", "Last 30 days"]]} any="Any time" /></Field>
        <Field label="Sort by"><Select name="sort" value={sp(params, "sort")} any={null} options={[["growth", "Growth"], ["revenue", "Est. revenue"], ["ads", "Active ads"], ["traffic", "Traffic"], ["activity", "Stock activity"], ["adspend", "Est. ad spend"], ["products", "Catalog size"], ["oldest", "Oldest store"], ["newest", "Recently found"]]} /></Field>
      </FilterBar>

      {rows.length === 0 ? <Empty title="No shops match these filters" /> : (
        <div className="card overflow-x-auto">
          <table className="w-full min-w-[960px]">
            <thead className="border-b border-line">
              <tr><th className="th">Shop</th><th className="th">Niche</th><th className="th">Growth</th><th className="th">Est. revenue/mo</th><th className="th">Traffic</th><th className="th">Active ads</th><th className="th">Products</th><th className="th">Avg price</th><th className="th">Found</th><th className="th"></th></tr>
            </thead>
            <tbody>
              {rows.map((s) => {
                const t = trafficTier(s.est_monthly_visits, s.traffic_rank);
                return (
                  <tr key={s.id} className="border-b border-line last:border-0 hover:bg-paper/60">
                    <td className="td">
                      <Link href={`/shops/${s.id}`} className="flex items-center gap-2.5">
                        <ShopBadge domain={s.domain} />
                        <div className="min-w-0">
                          <div className="truncate font-semibold hover:underline">{s.name ?? s.domain}</div>
                          <div className="truncate text-xs text-muted">{s.domain}{s.country ? ` · ${s.country}` : ""}</div>
                        </div>
                      </Link>
                    </td>
                    <td className="td text-muted">{s.niche ?? "–"}</td>
                    <td className="td"><GrowthPill score={s.growth_score} /></td>
                    <td className="td font-medium">{fmtMoney(s.est_monthly_revenue, s.currency)}</td>
                    <td className="td"><div>{t.label}</div><div className="text-[11px] text-muted">{t.visits}</div></td>
                    <td className="td">{s.active_ads > 0 ? <Link className="font-medium text-signal hover:underline" href={`/ads?shop=${s.id}&status=active`}>{s.active_ads}</Link> : 0}</td>
                    <td className="td">{fmtNum(s.product_count)}</td>
                    <td className="td">{fmtMoney(s.avg_price, s.currency)}</td>
                    <td className="td text-xs text-muted">{ago(s.first_seen)}</td>
                    <td className="td">
                      <form action={toggleTrackAction}>
                        <input type="hidden" name="shopId" value={s.id} />
                        <button className={`btn !px-2 !py-1 text-xs ${s.tracked ? "bg-signal-soft text-signal" : "btn-ghost"}`}>{s.tracked ? "● Tracking" : "Track"}</button>
                      </form>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <Pagination base="/shops" params={params} page={page} total={total} />
      <p className="mt-4 text-xs text-muted">Revenue is an estimate from traffic rank, prices and ad activity. <Link className="underline" href={withParams("/settings", {}, { tab: "method" })}>How estimates work</Link></p>
    </>
  );
}
