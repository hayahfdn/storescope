import Link from "next/link";
import { ago, daysSince, fmtMoney, fmtNum } from "@/lib/format";
import type { Row } from "@/lib/queries";
import { SaveMenu } from "./SaveMenu";

const PLATFORM: Record<string, [string, string]> = {
  meta: ["Meta", "bg-[#e7efff] text-[#2952cc]"],
  tiktok: ["TikTok", "bg-[#f1f1f1] text-black"],
  google: ["Google", "bg-[#e6f4ea] text-[#137333]"],
  youtube: ["YouTube", "bg-[#fdecea] text-[#c5221f]"],
  snap: ["Snapchat", "bg-[#fffc00] text-black"],
  linkedin: ["LinkedIn", "bg-[#e8f1fb] text-[#0a66c2]"],
  pinterest: ["Pinterest", "bg-[#fde8ea] text-[#bd081c]"],
};

export function AdCard({ ad, folders }: { ad: Row; folders: Row[] }) {
  const days = daysSince(ad.start_date);
  const key = ad.platform === "google" && ad.media_type === "video" ? "youtube" : ad.platform;
  const [pl, plCls] = PLATFORM[key] ?? [ad.platform, "bg-paper"];
  const scaling = ad.variants >= 5 || (days != null && days >= 30 && ad.is_active);
  return (
    <div className="card flex flex-col overflow-hidden">
      <div className="flex items-center gap-2 px-3 py-2.5">
        {ad.adv_avatar
          // eslint-disable-next-line @next/next/no-img-element
          ? <img src={ad.adv_avatar} alt="" className="h-7 w-7 rounded-full border border-line" referrerPolicy="no-referrer" />
          : <div className="flex h-7 w-7 items-center justify-center rounded-full bg-paper text-xs font-bold">{(ad.adv_name ?? "?")[0]}</div>}
        <div className="min-w-0 flex-1">
          <div className="truncate text-[13px] font-semibold">{ad.adv_name ?? ad.landing_domain ?? "Unknown advertiser"}</div>
          <div className="text-[11px] text-muted">{ad.start_date ? `Started ${ago(ad.start_date)}` : "Start date unknown"}</div>
        </div>
        <span className={`chip ${plCls}`}>{pl}</span>
      </div>
      <div className="relative aspect-square bg-paper">
        {ad.video_url ? (
          <video src={ad.video_url} poster={ad.image_url ?? undefined} controls preload="none" className="h-full w-full object-cover" />
        ) : ad.image_url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={ad.image_url} alt="" loading="lazy" referrerPolicy="no-referrer" className="h-full w-full object-cover" />
        ) : (
          <div className="flex h-full items-center justify-center p-4 text-center text-sm text-muted">{ad.body?.slice(0, 160) ?? "No preview"}</div>
        )}
        <div className="absolute left-2 top-2 flex gap-1">
          <span className={`chip ${ad.is_active ? "bg-mint text-white" : "bg-ink/70 text-white"}`}>{ad.is_active ? "Active" : "Stopped"}</span>
          {ad.variants_7d > 0 ? <span className="chip bg-signal text-white">📈 +{ad.variants_7d} copies this week</span>
            : scaling && <span className="chip bg-signal text-white">Scaling</span>}
        </div>
      </div>
      <div className="flex flex-1 flex-col gap-2 p-3">
        <p className="line-clamp-3 text-[13px] leading-snug text-ink-2">{ad.body || ad.title || "—"}</p>
        <div className="mt-auto grid grid-cols-4 gap-1 rounded-lg bg-paper p-2 text-center">
          <div><div className="text-[10px] uppercase text-muted">Running</div><div className="font-semibold">{days != null ? `${days}d` : "–"}</div></div>
          <div><div className="text-[10px] uppercase text-muted">Copies</div><div className="font-semibold">{ad.variants ?? 1}</div></div>
          <div title={ad.spend_basis === "reported" ? "Spend range published by the platform" : ad.spend_basis === "reach" ? "Estimated from EU reach" : "Rough estimate from run time and copies"}>
            <div className="text-[10px] uppercase text-muted">Est. spend</div><div className="font-semibold">{ad.est_spend != null ? `${ad.spend_basis === "reported" ? "" : "~"}${fmtMoney(ad.est_spend)}` : "–"}</div></div>
          <div title={ad.impressions_low != null || ad.impressions_high != null ? `Published impressions: ${fmtNum(ad.impressions_low)}–${fmtNum(ad.impressions_high)}` : ad.eu_reach ? `EU reach ${fmtNum(ad.eu_reach)}` : "Estimated from spend"}>
            <div className="text-[10px] uppercase text-muted">Views</div>
            <div className="font-semibold">{ad.est_impressions ? `${ad.spend_basis === "runtime" ? "~" : ""}${fmtNum(ad.est_impressions)}` : ad.views ? fmtNum(ad.views) : "–"}</div></div>
        </div>
        {(ad.countries?.length > 0 || ad.last_shown) && (
          <div className="truncate text-[11px] text-muted" title={ad.countries?.join(", ")}>
            {ad.countries?.length ? `📍 ${ad.countries.slice(0, 6).join(", ")}${ad.countries.length > 6 ? ` +${ad.countries.length - 6}` : ""}` : ""}
            {ad.last_shown ? ` · last shown ${ago(ad.last_shown)}` : ""}
          </div>
        )}
        <div className="flex items-center gap-2">
          {ad.shop_id ? <Link href={`/shops/${ad.shop_id}`} className="truncate text-xs font-medium text-signal hover:underline">{ad.domain ?? ad.landing_domain}</Link>
            : <span className="truncate text-xs text-muted">{ad.landing_domain ?? ""}</span>}
          <div className="ml-auto flex gap-1">
            {ad.link_url && <a href={ad.link_url} target="_blank" rel="noreferrer noopener" className="btn-ghost !px-2 !py-1 text-xs">Visit</a>}
            <SaveMenu type="ad" id={ad.id} folders={folders} compact />
          </div>
        </div>
      </div>
    </div>
  );
}
