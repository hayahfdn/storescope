import Link from "next/link";
import { ago, fmtDate, fmtNum } from "@/lib/format";
import type { Row } from "@/lib/queries";
import { Sparkline } from "./ui";

export const EVENT: Record<string, [string, string, string]> = {
  launch: ["Launch", "✦", "bg-mint text-white"],
  price_up: ["Price up", "▲", "bg-paper"],
  price_down: ["Price cut", "▼", "bg-paper"],
  sale_start: ["Discount", "%", "bg-signal-soft text-signal"],
  sale_end: ["Discount ended", "%", "bg-paper"],
  sitewide_sale: ["Store-wide sale", "%", "bg-signal text-white"],
  sale_ended: ["Sale ended", "%", "bg-ink/70 text-white"],
  sold_out: ["Sold out", "○", "bg-ink text-white"],
  restock: ["Restock", "●", "bg-mint text-white"],
  theme: ["Theme change", "◧", "bg-paper"],
  app_added: ["App installed", "+", "bg-paper"],
  app_removed: ["App removed", "−", "bg-paper"],
  new_markets: ["New markets", "◍", "bg-mint text-white"],
  ad_burst: ["Ad burst", "▶", "bg-signal text-white"],
  ads_paused: ["Ads paused", "‖", "bg-ink/70 text-white"],
  new_platform: ["New ad channel", "▶", "bg-signal-soft text-signal"],
};

export function EventRow({ e, showShop }: { e: Row; showShop?: boolean }) {
  const [label, icon, cls] = EVENT[e.kind] ?? [e.kind, "•", "bg-paper"];
  return (
    <li className="flex items-start gap-3 py-2">
      <span className={`chip shrink-0 ${cls}`} title={label}>{icon} {label}</span>
      <div className="min-w-0 flex-1 text-sm">
        {showShop && <Link href={`/shops/${e.shop_id}?tab=behaviour`} className="mr-1.5 font-semibold hover:underline">{e.shop_name ?? e.domain}</Link>}
        <span className="text-ink-2">{e.title}</span>
      </div>
      <span className="shrink-0 text-xs text-muted" title={fmtDate(e.day)}>{ago(e.day)}</span>
    </li>
  );
}

export function Bars({ data, height = 80, label }: { data: { k: string; n: number }[]; height?: number; label?: (k: string) => string }) {
  const max = Math.max(1, ...data.map((d) => d.n));
  return (
    <div>
      <div className="flex items-end gap-1" style={{ height }}>
        {data.map((d) => (
          <div key={d.k} className="group relative flex-1" title={`${label ? label(d.k) : d.k}: ${d.n}`}>
            <div className="rounded-t bg-signal/80 group-hover:bg-signal" style={{ height: Math.max(2, (d.n / max) * height) }} />
          </div>
        ))}
      </div>
      <div className="mt-1 flex justify-between text-[10px] text-muted">
        <span>{label ? label(data[0]?.k ?? "") : data[0]?.k}</span><span>{label ? label(data.at(-1)?.k ?? "") : data.at(-1)?.k}</span>
      </div>
    </div>
  );
}

const pct = (x: number | null | undefined) => (x == null ? "–" : `${Math.round(x * 100)}%`);
const monthLabel = (k: string) => (k ? new Date(`${k}-01T00:00:00Z`).toLocaleDateString("en", { month: "short", year: "2-digit" }) : "");
const weekLabel = (k: string) => (k ? new Date(`${k}T00:00:00Z`).toLocaleDateString("en", { month: "short", day: "numeric" }) : "");
const DOW = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

function Chips({ items }: { items: { k: string; n: number }[] }) {
  if (!items.length) return <span className="text-sm text-muted">–</span>;
  return <div className="flex flex-wrap gap-1.5">{items.map((i) => <span key={i.k} className="chip bg-paper text-[12px] capitalize">{i.k} · {fmtNum(i.n)}</span>)}</div>;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function BehaviourView({ b }: { b: any }) {
  const { launches, pricing, ads, stack, insights, events, shop } = b;
  return (
    <div className="space-y-6">
      <div className="card p-5">
        <h3 className="mb-2 font-display text-lg font-semibold">How this business behaves</h3>
        {insights.length ? <ul className="list-disc space-y-1 pl-5 text-sm text-ink-2">{insights.map((i: string) => <li key={i}>{i}</li>)}</ul>
          : <p className="text-sm text-muted">Not enough data yet. Scan the store and track it for a few days.</p>}
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="card p-4">
          <div className="flex items-baseline justify-between"><h3 className="font-display font-semibold">Launch cadence</h3><span className="text-xs text-muted">products per month</span></div>
          <div className="my-2 grid grid-cols-3 gap-1 rounded-lg bg-paper p-2 text-center text-sm">
            <div><div className="text-[10px] uppercase text-muted">Last 90d</div><div className="font-semibold">{launches.last90}</div></div>
            <div><div className="text-[10px] uppercase text-muted">Typical gap</div><div className="font-semibold">{launches.medianGapDays != null ? `${launches.medianGapDays.toFixed(launches.medianGapDays < 2 ? 1 : 0)}d` : "–"}</div></div>
            <div><div className="text-[10px] uppercase text-muted">Last launch</div><div className="font-semibold">{launches.lastLaunch ? ago(launches.lastLaunch) : "–"}</div></div>
          </div>
          <Bars data={launches.months.map((m: Row) => ({ k: m.month, n: m.n }))} label={monthLabel} />
        </div>

        <div className="card p-4">
          <div className="flex items-baseline justify-between"><h3 className="font-display font-semibold">Pricing strategy</h3><span className="text-xs text-muted">{shop.currency}</span></div>
          <div className="my-2 grid grid-cols-3 gap-1 rounded-lg bg-paper p-2 text-center text-sm">
            <div><div className="text-[10px] uppercase text-muted">Median</div><div className="font-semibold">{pricing.median != null ? pricing.median.toFixed(0) : "–"}</div></div>
            <div><div className="text-[10px] uppercase text-muted">On sale</div><div className="font-semibold">{pct(pricing.saleShare)}</div></div>
            <div><div className="text-[10px] uppercase text-muted">Avg discount</div><div className="font-semibold">{pct(pricing.avgDiscount)}</div></div>
          </div>
          <Bars data={pricing.buckets.map((x: Row) => ({ k: x.label, n: x.n }))} />
          <p className="mt-2 text-xs text-muted">Charm prices (…99/…95): {pct(pricing.charmShare)} · range {pricing.min ?? "–"}–{pricing.max ?? "–"}</p>
        </div>

        <div className="card p-4">
          <div className="flex items-baseline justify-between"><h3 className="font-display font-semibold">Promotion pattern</h3><span className="text-xs text-muted">% of catalog discounted</span></div>
          <div className="my-1 font-display text-xl font-bold">{pct(pricing.promo.at(-1)?.share ?? pricing.saleShare)}</div>
          {pricing.promo.length > 1 ? <Sparkline values={pricing.promo.map((p: Row) => p.share)} width={300} height={56} />
            : <p className="text-sm text-muted">Daily history starts with today&apos;s scan.</p>}
          <ul className="mt-2 space-y-0.5 text-xs text-muted">
            {events.filter((e: Row) => ["sitewide_sale", "sale_ended"].includes(e.kind)).slice(0, 4).map((e: Row) => <li key={e.id}>{fmtDate(e.day)}: {e.title}</li>)}
          </ul>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="card p-4 lg:col-span-2">
          <div className="flex items-baseline justify-between"><h3 className="font-display font-semibold">Ad habits</h3><span className="text-xs text-muted">new ads per week (12 weeks)</span></div>
          <div className="my-2 grid grid-cols-2 gap-1 rounded-lg bg-paper p-2 text-center text-sm sm:grid-cols-5">
            <div><div className="text-[10px] uppercase text-muted">New, 4 wks</div><div className="font-semibold">{fmtNum(ads.last28)}</div></div>
            <div><div className="text-[10px] uppercase text-muted">Active</div><div className="font-semibold">{fmtNum(ads.active)}</div></div>
            <div><div className="text-[10px] uppercase text-muted">Evergreen 30d+</div><div className="font-semibold">{fmtNum(ads.evergreen)}</div></div>
            <div><div className="text-[10px] uppercase text-muted">Median life</div><div className="font-semibold">{ads.median_life != null ? `${Math.round(Number(ads.median_life))}d` : "–"}</div></div>
            <div><div className="text-[10px] uppercase text-muted">Killed ≤7d</div><div className="font-semibold">{ads.stopped ? pct(ads.quick_kills / ads.stopped) : "–"}</div></div>
          </div>
          <Bars data={ads.weeks.map((w: Row) => ({ k: w.week, n: w.n }))} label={weekLabel} />
          <div className="mt-3 grid gap-3 text-sm sm:grid-cols-2">
            <div><div className="label mb-1">Channels</div><Chips items={ads.platforms} /></div>
            <div><div className="label mb-1">Formats</div><Chips items={ads.mix} /></div>
            <div><div className="label mb-1">Top CTAs</div><Chips items={ads.ctas} /></div>
            <div><div className="label mb-1">Target countries</div><Chips items={ads.countries} /></div>
            <div><div className="label mb-1">Offers in ad copy</div><Chips items={ads.offerWords.map(([k, n]: [string, number]) => ({ k, n }))} /></div>
            <div><div className="label mb-1">Launch day</div>
              <Chips items={[...ads.weekday].sort((a: Row, c: Row) => c.n - a.n).slice(0, 3).map((w: Row) => ({ k: DOW[w.d - 1], n: w.n }))} /></div>
          </div>
        </div>

        <div className="card p-4">
          <h3 className="mb-2 font-display font-semibold">Marketing stack</h3>
          {stack.length ? (
            <dl className="space-y-1.5 text-sm">
              {stack.map(([cat, apps]: [string, string[]]) => (
                <div key={cat} className="flex justify-between gap-2"><dt className="text-muted">{cat}</dt><dd className="text-right font-medium">{apps.join(", ")}</dd></div>
              ))}
            </dl>
          ) : <p className="text-sm text-muted">No marketing apps detected.</p>}
          <div className="label mb-1 mt-3">Tracking pixels</div>
          <div className="flex flex-wrap gap-1.5">
            {b.pixels.length ? b.pixels.map((p: string) => <span key={p} className={`chip text-[12px] ${b.pixelsNoAds.includes(p) ? "bg-signal-soft text-signal" : "bg-paper"}`} title={b.pixelsNoAds.includes(p) ? "Pixel installed, no ads found on this channel" : ""}>{p}</span>)
              : <span className="text-sm text-muted">None detected</span>}
          </div>
        </div>
      </div>

      <div className="card p-4">
        <div className="flex items-baseline justify-between"><h3 className="font-display font-semibold">Activity timeline</h3><Link href="/activity" className="text-sm text-muted hover:text-ink">All stores →</Link></div>
        {events.length ? <ul className="divide-y divide-line">{events.map((e: Row) => <EventRow key={e.id} e={e} />)}</ul>
          : <p className="text-sm text-muted">Events appear from the second daily scan: launches, price and discount changes, sales, sell-outs, restocks, theme and app changes, new markets and ad bursts.</p>}
      </div>
    </div>
  );
}
