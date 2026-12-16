import Link from "next/link";
import { Empty, Field, FilterBar, PageHeader, Pagination, Select, Thumb } from "@/components/ui";
import { ago, fmtMoney, fmtNum, sp, spNum, type SP } from "@/lib/format";
import { listLandingPages } from "@/lib/queries";

export const metadata = { title: "Landing pages" };

export default async function LandingPagesPage({ searchParams }: PageProps<"/landing-pages">) {
  const params = (await searchParams) as SP;
  const { rows, total, page } = await listLandingPages({ q: sp(params, "q"), minAds: spNum(params, "minAds"), sort: sp(params, "sort"), page: spNum(params, "page") });
  return (
    <>
      <PageHeader title="Landing pages" subtitle={`${fmtNum(total)} pages that ads are sending traffic to`} />
      <FilterBar reset="/landing-pages">
        <Field label="URL contains" wide><input name="q" defaultValue={sp(params, "q")} placeholder="/products/ or domain" className="input" /></Field>
        <Field label="Min ads"><input name="minAds" type="number" min={1} defaultValue={sp(params, "minAds")} className="input" /></Field>
        <Field label="Sort by"><Select name="sort" value={sp(params, "sort")} any={null} options={[["ads", "Active ads"], ["total", "Total ads"], ["newest", "Latest ad"], ["reach", "EU reach"]]} /></Field>
      </FilterBar>
      {rows.length === 0 ? <Empty title="No landing pages yet" /> : (
        <div className="card overflow-x-auto">
          <table className="w-full min-w-[860px]">
            <thead className="border-b border-line"><tr><th className="th">Page</th><th className="th">Offer</th><th className="th">Active ads</th><th className="th">Total ads</th><th className="th">Ad copies</th><th className="th">EU reach</th><th className="th">Latest ad</th></tr></thead>
            <tbody>
              {rows.map((l) => (
                <tr key={l.url} className="border-b border-line last:border-0 hover:bg-paper/60">
                  <td className="td max-w-[360px]">
                    <a href={l.url} target="_blank" rel="noreferrer noopener" className="block truncate font-medium hover:underline">{l.url.replace(/^https?:\/\/(www\.)?/, "")}</a>
                    {l.shop_id && <Link href={`/shops/${l.shop_id}`} className="text-xs text-signal hover:underline">{l.shop_name ?? l.domain}</Link>}
                  </td>
                  <td className="td">{l.product_title ? (
                    <Link href={`/products/${l.product_id}`} className="flex items-center gap-2 hover:underline"><Thumb src={l.product_image} alt="" className="h-9 w-9 rounded" /><span className="line-clamp-1 max-w-[200px]">{l.product_title}</span><span className="text-muted">{fmtMoney(l.price, l.currency)}</span></Link>
                  ) : <span className="text-muted">{l.url.includes("/collections/") ? "Collection" : l.url.includes("/pages/") ? "Custom page" : "Home / other"}</span>}</td>
                  <td className="td font-medium text-signal">{l.active_ads}</td>
                  <td className="td">{l.ad_count}</td>
                  <td className="td">{fmtNum(l.variants)}</td>
                  <td className="td">{fmtNum(l.eu_reach)}</td>
                  <td className="td text-xs text-muted">{ago(l.latest_ad)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Pagination base="/landing-pages" params={params} page={page} total={total} />
    </>
  );
}
