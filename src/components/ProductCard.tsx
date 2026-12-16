import Link from "next/link";
import { ago, fmtMoney, fmtNum } from "@/lib/format";
import type { Row } from "@/lib/queries";
import { SaveMenu } from "./SaveMenu";
import { Thumb } from "./ui";

export function ProductCard({ p, folders }: { p: Row; folders: Row[] }) {
  const discount = p.compare_at_price && Number(p.compare_at_price) > Number(p.price)
    ? Math.round((1 - Number(p.price) / Number(p.compare_at_price)) * 100) : 0;
  return (
    <div className="card flex flex-col overflow-hidden">
      <Link href={`/products/${p.id}`} className="relative block aspect-square">
        <Thumb src={p.image_url ? `${p.image_url}${p.image_url.includes("?") ? "&" : "?"}width=500` : null} alt={p.title} className="h-full w-full" />
        <div className="absolute left-2 top-2 flex gap-1">
          {p.best_seller_rank && p.best_seller_rank <= 10 && <span className="chip bg-ink text-white">#{p.best_seller_rank} best seller</span>}
          {p.ad_count > 0 && <span className="chip bg-signal text-white">{p.ad_count} ads</span>}
          {p.activity_30d > 0 && <span className="chip bg-mint text-white" title="Times stock or inventory changed in the last 30 days">⚡ {p.activity_30d} sales signals</span>}
        </div>
      </Link>
      <div className="flex flex-1 flex-col gap-1.5 p-3">
        <Link href={`/products/${p.id}`} className="line-clamp-2 text-[13px] font-semibold leading-snug hover:underline">{p.title}</Link>
        <div className="flex items-baseline gap-1.5">
          <span className="font-display text-lg font-bold">{fmtMoney(p.price, p.currency)}</span>
          {discount > 0 && <span className="text-xs text-muted line-through">{fmtMoney(p.compare_at_price, p.currency)}</span>}
          {discount > 0 && <span className="text-xs font-semibold text-mint">-{discount}%</span>}
        </div>
        <div className="grid grid-cols-2 gap-1 rounded-lg bg-paper p-2 text-center">
          <div><div className="text-[10px] uppercase text-muted">Est. rev/mo</div><div className="font-semibold">{fmtMoney(p.est_monthly_revenue, p.currency)}</div></div>
          <div><div className="text-[10px] uppercase text-muted">Est. units</div><div className="font-semibold">{fmtNum(p.est_monthly_units)}</div></div>
        </div>
        {p.est_ad_spend > 0 && (
          <div className="text-[11px] text-muted">Ad spend ~{fmtMoney(p.est_ad_spend)}/mo{p.est_monthly_revenue > 0 ? ` · ROAS ~${(Number(p.est_monthly_revenue) / Number(p.est_ad_spend)).toFixed(1)}×` : ""}</div>
        )}
        {p.review_count > 0 && (
          <div className="text-[11px] text-muted">★ {p.review_rating ? Number(p.review_rating).toFixed(1) : "–"} · {fmtNum(p.review_count)} reviews{p.reviews_30d > 0 && <span className="font-semibold text-mint"> · +{p.reviews_30d}/mo</span>}</div>
        )}
        <div className="mt-auto flex items-center gap-2 pt-1">
          <Link href={`/shops/${p.shop_id}`} className="truncate text-xs font-medium text-signal hover:underline">{p.domain}</Link>
          <span className="text-[11px] text-muted">· {ago(p.published_at)}</span>
          <div className="ml-auto"><SaveMenu type="product" id={p.id} folders={folders} compact /></div>
        </div>
      </div>
    </div>
  );
}
