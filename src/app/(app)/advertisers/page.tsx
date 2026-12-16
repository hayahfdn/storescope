import Link from "next/link";
import { Empty, Field, FilterBar, PageHeader, Pagination, Select, ShopBadge } from "@/components/ui";
import { ago, fmtMoney, fmtNum, sp, spNum, type SP } from "@/lib/format";
import { listAdvertisers } from "@/lib/queries";

export const metadata = { title: "Advertisers" };

export default async function AdvertisersPage({ searchParams }: PageProps<"/advertisers">) {
  const params = (await searchParams) as SP;
  const { rows, total, page } = await listAdvertisers({ q: sp(params, "q"), platform: sp(params, "platform"), minAds: spNum(params, "minAds"), sort: sp(params, "sort"), page: spNum(params, "page") });
  return (
    <>
      <PageHeader title="Advertisers" subtitle={`${fmtNum(total)} ad accounts, traced back to the stores they promote`} />
      <FilterBar reset="/advertisers">
        <Field label="Search" wide><input name="q" defaultValue={sp(params, "q")} placeholder="Page name or domain" className="input" /></Field>
        <Field label="Platform"><Select name="platform" value={sp(params, "platform")} options={[["meta", "Meta"], ["tiktok", "TikTok"], ["google", "Google & YouTube"], ["snap", "Snapchat"], ["linkedin", "LinkedIn"], ["pinterest", "Pinterest"]]} /></Field>
        <Field label="Min active ads"><input name="minAds" type="number" min={0} defaultValue={sp(params, "minAds")} className="input" /></Field>
        <Field label="Sort by"><Select name="sort" value={sp(params, "sort")} any={null} options={[["active", "Active ads"], ["total", "Total ads"], ["followers", "Followers"], ["newest", "Recently found"]]} /></Field>
      </FilterBar>
      {rows.length === 0 ? <Empty title="No advertisers yet" /> : (
        <div className="card overflow-x-auto">
          <table className="w-full min-w-[800px]">
            <thead className="border-b border-line"><tr><th className="th">Advertiser</th><th className="th">Platform</th><th className="th">Active ads</th><th className="th">Total ads</th><th className="th">Followers</th><th className="th">Store</th><th className="th">Est. store revenue</th><th className="th">Found</th></tr></thead>
            <tbody>
              {rows.map((a) => (
                <tr key={a.id} className="border-b border-line last:border-0 hover:bg-paper/60">
                  <td className="td"><Link href={`/ads?advertiser=${encodeURIComponent(a.id)}`} className="font-semibold hover:underline">{a.name ?? a.id}</Link>
                    {a.page_url && <a href={a.page_url} target="_blank" rel="noreferrer noopener" className="ml-2 text-xs text-muted hover:text-ink">page ↗</a>}</td>
                  <td className="td capitalize">{a.platform}</td>
                  <td className="td font-medium text-signal">{a.active_ads}</td>
                  <td className="td">{a.total_ads}</td>
                  <td className="td">{fmtNum(a.followers)}</td>
                  <td className="td">{a.shop_id ? <Link href={`/shops/${a.shop_id}`} className="flex items-center gap-2 hover:underline"><ShopBadge domain={a.domain} size={20} />{a.domain}</Link> : <span className="text-muted">–</span>}</td>
                  <td className="td">{fmtMoney(a.est_monthly_revenue)}</td>
                  <td className="td text-xs text-muted">{ago(a.first_seen)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Pagination base="/advertisers" params={params} page={page} total={total} />
    </>
  );
}
