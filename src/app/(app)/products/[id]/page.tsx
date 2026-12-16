import Link from "next/link";
import { notFound } from "next/navigation";
import { AdCard } from "@/components/AdCard";
import { SaveMenu } from "@/components/SaveMenu";
import { Empty, Sparkline, Stat, Thumb } from "@/components/ui";
import { ago, fmtDate, fmtMoney, fmtNum } from "@/lib/format";
import { getProduct, listFolders } from "@/lib/queries";

export default async function ProductPage({ params }: PageProps<"/products/[id]">) {
  const { id } = await params;
  if (!/^\d+$/.test(id)) notFound();
  const [data, folders] = await Promise.all([getProduct(id), listFolders()]);
  if (!data) notFound();
  const { product: p, history, ads } = data;
  return (
    <>
      <div className="mb-6 grid gap-6 md:grid-cols-[320px_1fr]">
        <Thumb src={p.image_url} alt={p.title} className="aspect-square w-full rounded-xl border border-line" />
        <div>
          <Link href={`/shops/${p.shop_id}`} className="text-sm font-medium text-signal hover:underline">{p.shop_name ?? p.domain}</Link>
          <h1 className="mt-1 font-display text-[26px] font-bold leading-tight">{p.title}</h1>
          <div className="mt-1 text-sm text-muted">{[p.product_type, p.vendor].filter(Boolean).join(" · ")} · launched {fmtDate(p.published_at)} ({ago(p.published_at)})</div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="font-display text-3xl font-bold">{fmtMoney(p.price, p.currency)}</span>
            {p.compare_at_price && Number(p.compare_at_price) > Number(p.price) && <span className="text-muted line-through">{fmtMoney(p.compare_at_price, p.currency)}</span>}
          </div>
          <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat label="Est. revenue/mo" value={fmtMoney(p.est_monthly_revenue, p.currency)} hint="estimate" />
            <Stat label="Est. units/mo" value={fmtNum(p.est_monthly_units)} hint="estimate" />
            <Stat label="Best-seller rank" value={p.best_seller_rank ? `#${p.best_seller_rank}` : "–"} hint="in its store" />
            <Stat label="Ads" value={fmtNum(p.ad_count)} tone="signal" />
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            <a href={`https://${p.domain}/products/${p.handle}`} target="_blank" rel="noreferrer noopener" className="btn-primary">View on store ↗</a>
            <Link href={`/ads?q=${encodeURIComponent(p.title.split(" ").slice(0, 3).join(" "))}`} className="btn-ghost">Find similar ads</Link>
            <SaveMenu type="product" id={p.id} folders={folders} />
          </div>
          {p.tags?.length > 0 && <div className="mt-4 flex flex-wrap gap-1">{p.tags.slice(0, 20).map((t: string) => <span key={t} className="chip bg-paper">{t}</span>)}</div>}
        </div>
      </div>
      <div className="mb-8 grid gap-4 md:grid-cols-2">
        <div className="card p-4"><h3 className="mb-2 font-display font-semibold">Price history</h3><Sparkline values={history.map((h) => (h.price == null ? null : Number(h.price)))} width={480} height={60} /></div>
        <div className="card p-4"><h3 className="mb-2 font-display font-semibold">Best-seller rank</h3><Sparkline values={history.map((h) => h.best_seller_rank)} width={480} height={60} invert color="#1f9d74" /></div>
      </div>
      <h2 className="mb-3 font-display text-lg font-bold">Ads for this product</h2>
      {ads.length ? <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">{ads.map((a) => <AdCard key={a.id} ad={{ ...a, domain: p.domain }} folders={folders} />)}</div>
        : <Empty title="No ads linked to this product yet" />}
    </>
  );
}
