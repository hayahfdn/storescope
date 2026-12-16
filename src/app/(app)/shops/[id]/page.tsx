import Link from "next/link";
import { notFound } from "next/navigation";
import { AdCard } from "@/components/AdCard";
import { ProductCard } from "@/components/ProductCard";
import { BehaviourView } from "@/components/Behaviour";
import { SaveMenu } from "@/components/SaveMenu";
import { Empty, GrowthPill, ShopBadge, Sparkline, Stat, Tabs } from "@/components/ui";
import { rescanShopAction, scanAllAdsAction, toggleTrackAction } from "@/lib/actions";
import { ago, daysSince, fmtDate, fmtMoney, fmtNum, sp, trafficTier, type SP } from "@/lib/format";
import { APP_CATEGORY } from "@/lib/apps";
import { shopBehaviour } from "@/lib/behaviour";
import { getShop, listAds, listFolders, shopProducts, similarShops } from "@/lib/queries";

export const maxDuration = 300;

export default async function ShopPage({ params, searchParams }: PageProps<"/shops/[id]">) {
  const id = Number((await params).id);
  const q = (await searchParams) as SP;
  const tab = sp(q, "tab") ?? "overview";
  const [data, folders] = await Promise.all([getShop(id), listFolders()]);
  if (!data) notFound();
  const { shop, snapshots, advertisers, adStats } = data;
  const t = trafficTier(shop.est_monthly_visits, shop.traffic_rank);
  const base = `/shops/${id}`;

  return (
    <>
      <div className="mb-5 flex flex-wrap items-start gap-4">
        <ShopBadge domain={shop.domain} size={56} />
        <div className="min-w-0 flex-1">
          <h1 className="font-display text-[28px] font-bold leading-tight tracking-tight">{shop.name ?? shop.domain}</h1>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted">
            <a href={`https://${shop.domain}`} target="_blank" rel="noreferrer noopener" className="text-signal hover:underline">{shop.domain} ↗</a>
            {shop.niche && <span>{shop.niche}</span>}
            {shop.country && <span>{shop.country}</span>}
            {shop.currency && <span>{shop.currency}</span>}
            <span>Checked {ago(shop.last_checked)}</span>
            {Object.entries(shop.socials ?? {}).map(([k, v]) => (
              <a key={k} href={String(v)} target="_blank" rel="noreferrer noopener" className="capitalize hover:text-ink">{k}</a>
            ))}
          </div>
          {shop.description && <p className="mt-1.5 max-w-3xl text-sm text-ink-2">{shop.description}</p>}
          {shop.check_error && <p className="mt-1 text-xs text-signal">Last check failed: {shop.check_error}</p>}
        </div>
        <div className="flex gap-2">
          <form action={toggleTrackAction}>
            <input type="hidden" name="shopId" value={id} />
            <button className={shop.tracked ? "btn bg-signal-soft text-signal" : "btn-signal"}>{shop.tracked ? "● Tracking" : "Track brand"}</button>
          </form>
          <form action={rescanShopAction}>
            <input type="hidden" name="shopId" value={id} />
            <input type="hidden" name="ads" value="1" />
            <button className="btn-ghost">↻ Refresh</button>
          </form>
          <form action={scanAllAdsAction}>
            <input type="hidden" name="shopId" value={id} />
            <button className="btn-ghost" title="Look this brand up in Meta, TikTok, Google/YouTube, Snapchat, Pinterest and LinkedIn ad libraries now">▶ Scan all ad platforms</button>
          </form>
          <SaveMenu type="shop" id={id} folders={folders} />
        </div>
      </div>

      <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Stat label="Est. revenue/mo" value={fmtMoney(shop.est_monthly_revenue, shop.currency)} hint={shop.est_monthly_orders ? `~${fmtNum(shop.est_monthly_orders)} orders · ${basisLabel(shop.estimate_basis) ?? "estimate"}` : "estimate"} />
        <Stat label="Traffic" value={t.label} hint={t.visits === "<50K/mo" ? t.source : `${t.visits} · ${t.source}`} />
        <Stat label="Growth" value={<GrowthPill score={shop.growth_score} />} hint="30-day trend" />
        <Stat label="Active ads" value={fmtNum(adStats.active)} hint={`${shop.est_ad_spend ? `~${fmtMoney(shop.est_ad_spend)}/mo spend · ` : ""}+${adStats.last7} this week`} tone="signal" />
        <Stat label="Products" value={fmtNum(shop.product_count)} hint={`${fmtMoney(shop.min_price, shop.currency)} – ${fmtMoney(shop.max_price, shop.currency)}`} />
        <Stat label="Trustpilot" value={shop.trustpilot_rating ? `★ ${Number(shop.trustpilot_rating).toFixed(1)}` : "–"} hint={shop.trustpilot_reviews ? `${fmtNum(shop.trustpilot_reviews)} reviews` : "No rating found"} />
      </div>

      <Tabs base={base} params={q} active={tab} tabs={[["overview", "Overview"], ["behaviour", "Behaviour"], ["products", `Products (${fmtNum(shop.product_count)})`], ["ads", `Ads (${fmtNum(adStats.total)})`], ["tech", "Tech & apps"], ["similar", "Similar shops"]]} />

      {tab === "overview" && <Overview shop={shop} snapshots={snapshots} advertisers={advertisers} adStats={adStats} id={id} folders={folders} />}
      {tab === "behaviour" && <Behaviour id={id} />}
      {tab === "products" && <Products id={id} sort={sp(q, "sort") ?? "bestsellers"} folders={folders} />}
      {tab === "ads" && <Ads id={id} folders={folders} status={sp(q, "status")} />}
      {tab === "tech" && <Tech shop={shop} />}
      {tab === "similar" && <Similar id={id} />}
    </>
  );
}

/* eslint-disable @typescript-eslint/no-explicit-any */
async function Overview({ shop, snapshots, advertisers, adStats, id, folders }: any) {
  const top = await shopProducts(id, "bestsellers", 8);
  const series = (k: string) => snapshots.map((s: any) => (s[k] == null ? null : Number(s[k])));
  return (
    <div className="space-y-8">
      <div className="grid gap-4 md:grid-cols-3">
        <Trend title="Est. revenue/mo" values={series("est_monthly_revenue")} money={shop.currency} />
        <Trend title="Stock activity" note="30-day sales signals" values={series("sales_activity")} />
        <Trend title="Active ads" values={series("active_ads")} />
      </div>
      <div className="grid gap-4 md:grid-cols-3">
        <Profile shop={shop} />
        <Trend title="Traffic rank" note="lower is better" values={series("traffic_rank")} invert />
        <Trend title="Catalog size" values={series("product_count")} />
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <div className="card p-4">
          <h3 className="mb-2 font-display font-semibold">Ad mix</h3>
          <div className="grid grid-cols-4 gap-2 text-center text-sm">
            {[["Videos", adStats.videos], ["Images", adStats.images], ["Carousels", adStats.carousels], ["Oldest ad", adStats.oldest ? fmtDate(adStats.oldest) : "–"]].map(([l, v]) => (
              <div key={l} className="rounded-lg bg-paper p-2"><div className="text-[10px] uppercase text-muted">{l}</div><div className="font-semibold">{v}</div></div>
            ))}
          </div>
        </div>
        <div className="card p-4">
          <h3 className="mb-2 font-display font-semibold">Advertising pages</h3>
          {advertisers.length === 0 ? <p className="text-sm text-muted">No ad accounts linked yet.</p> : (
            <ul className="space-y-1.5 text-sm">
              {advertisers.map((a: any) => (
                <li key={a.id} className="flex items-center gap-2">
                  <span className="chip bg-paper capitalize">{a.platform}</span>
                  <Link href={`/ads?advertiser=${encodeURIComponent(a.id)}`} className="flex-1 truncate font-medium hover:underline">{a.name ?? a.id}</Link>
                  <span className="text-muted">{a.active_ads} active</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
      <div>
        <div className="mb-3 flex items-baseline justify-between">
          <h3 className="font-display text-lg font-bold">Best sellers</h3>
          <Link href={`/shops/${id}?tab=products`} className="text-sm text-muted hover:text-ink">All products →</Link>
        </div>
        {top.length ? <div className="grid grid-cols-2 gap-4 md:grid-cols-4">{top.map((p) => <ProductCard key={p.id} p={{ ...p, domain: shop.domain, currency: shop.currency }} folders={folders} />)}</div>
          : <Empty title="No products yet">This store has not been scanned, or it hides its product feed.</Empty>}
      </div>
    </div>
  );
}

const BASIS_LABEL: Record<string, string> = { traffic: "traffic", stock: "stock moves", reviews: "new reviews", ads: "ad activity (rough)" };
const basisLabel = (b?: string | null) => (b ? `from ${b.split("+").map((x) => BASIS_LABEL[x] ?? x).join(" + ")}` : undefined);

function Profile({ shop }: { shop: any }) {
  const age = daysSince(shop.store_since ?? shop.oldest_product);
  const rows: [string, React.ReactNode][] = [
    ["Online since", shop.store_since ? `${fmtDate(shop.store_since)}${age != null ? ` (${age >= 365 ? `${(age / 365).toFixed(1)} yrs` : `${age} days`})` : ""}` : "–"],
    ["Oldest product", fmtDate(shop.oldest_product)],
    ["Location", [shop.city, shop.country].filter(Boolean).join(", ") || "–"],
    ["Ships to", shop.ships_to ? `${fmtNum(shop.ships_to)} ${shop.ships_to === 1 ? "country" : "countries"}` : "–"],
    ["Est. orders/mo", shop.est_monthly_orders ? `~${fmtNum(shop.est_monthly_orders)}` : "–"],
    ["Estimate basis", basisLabel(shop.estimate_basis) ?? "–"],
    ["New reviews (30d)", shop.reviews_30d != null ? fmtNum(shop.reviews_30d) : shop.reviews_checked ? "Tracking, needs 5+ days" : "–"],
    ["Est. ad spend/mo", shop.est_ad_spend ? `~${fmtMoney(shop.est_ad_spend)}` : "–"],
    ["Ad views (all ads)", shop.est_impressions ? `~${fmtNum(shop.est_impressions)}` : "–"],
    ["Ads last checked", shop.ads_checked ? ago(shop.ads_checked) : "daily (Meta)"],
    ["Est. ROAS", shop.est_ad_spend > 0 && shop.est_monthly_revenue ? `${(Number(shop.est_monthly_revenue) / Number(shop.est_ad_spend)).toFixed(1)}×` : "–"],
    ["Stock activity", shop.sales_activity != null ? `${fmtNum(shop.sales_activity)} signals in 30 days` : "Needs 3+ daily scans"],
    ["Published products", fmtNum(shop.published_products ?? shop.product_count)],
  ];
  return (
    <div className="card p-4">
      <h3 className="mb-2 font-display font-semibold">Store profile</h3>
      <dl className="space-y-1.5 text-sm">
        {rows.map(([k, v]) => <div key={k} className="flex justify-between gap-2"><dt className="text-muted">{k}</dt><dd className="truncate text-right font-medium">{v}</dd></div>)}
      </dl>
    </div>
  );
}

function Trend({ title, values, invert, note, money }: { title: string; values: (number | null)[]; invert?: boolean; note?: string; money?: string }) {
  const last = [...values].reverse().find((v) => v != null);
  return (
    <div className="card p-4">
      <div className="flex items-baseline justify-between"><h3 className="font-display font-semibold">{title}</h3><span className="text-xs text-muted">{note}</span></div>
      <div className="my-1 font-display text-xl font-bold">{last != null ? (money ? fmtMoney(last, money) : fmtNum(last)) : "–"}</div>
      <Sparkline values={values} width={300} height={48} invert={invert} />
    </div>
  );
}

async function Behaviour({ id }: { id: number }) {
  const b = await shopBehaviour(id);
  return b ? <BehaviourView b={b} /> : null;
}

async function Products({ id, sort, folders }: { id: number; sort: string; folders: any[] }) {
  const [rows, data] = await Promise.all([shopProducts(id, sort, 200), getShop(id)]);
  const shop = data!.shop;
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-2 text-sm">
        {[["bestsellers", "Best sellers"], ["activity", "Selling now"], ["reviews", "New reviews"], ["newest", "Newest"], ["ads", "Most advertised"], ["price", "Highest price"]].map(([k, l]) => (
          <Link key={k} href={`/shops/${id}?tab=products&sort=${k}`} className={sort === k ? "btn-primary" : "btn-ghost"}>{l}</Link>
        ))}
        <a href={`/api/export/products?shop=${id}`} className="btn-ghost ml-auto">Export CSV</a>
      </div>
      {rows.length ? <div className="grid grid-cols-2 gap-4 md:grid-cols-4 xl:grid-cols-5">{rows.map((p) => <ProductCard key={p.id} p={{ ...p, domain: shop.domain, currency: shop.currency }} folders={folders} />)}</div>
        : <Empty title="No products found" />}
    </>
  );
}

async function Ads({ id, folders, status }: { id: number; folders: any[]; status?: string }) {
  const { rows } = await listAds({ shop: id, sort: "longest", status: status ?? "active" });
  return (
    <>
      <div className="mb-4 flex gap-2 text-sm">
        {[["active", "Active"], ["inactive", "Stopped"], ["all", "All"]].map(([k, l]) => (
          <Link key={k} href={`/shops/${id}?tab=ads&status=${k}`} className={(status ?? "active") === k ? "btn-primary" : "btn-ghost"}>{l}</Link>
        ))}
        <Link href={`/ads?shop=${id}`} className="btn-ghost ml-auto">Open in ad library →</Link>
      </div>
      {rows.length ? <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">{rows.map((a) => <AdCard key={a.id} ad={a} folders={folders} />)}</div>
        : <Empty title="No ads found">Track this brand or press Refresh to look up its ads.</Empty>}
    </>
  );
}

function Tech({ shop }: { shop: any }) {
  const block = (title: string, items: string[]) => (
    <div className="card p-4">
      <h3 className="mb-2 font-display font-semibold">{title}</h3>
      {items.length ? <div className="flex flex-wrap gap-1.5">{items.map((i) => <Link key={i} href={`/shops?app=${encodeURIComponent(i)}`} className="chip bg-paper text-[12px] hover:bg-line">{i}</Link>)}</div>
        : <p className="text-sm text-muted">Nothing detected.</p>}
    </div>
  );
  return (
    <div className="grid gap-4 md:grid-cols-3">
      <div className="card p-4">
        <h3 className="mb-2 font-display font-semibold">Store setup</h3>
        <dl className="space-y-1.5 text-sm">
          {[["Platform", shop.is_shopify ? "Shopify" : "Unknown"], ["Theme", shop.theme_name ?? "Custom / hidden"], ["Language", shop.language ?? "–"], ["Currency", shop.currency ?? "–"], ["First seen", fmtDate(shop.first_seen)], ["Found via", shop.source]].map(([k, v]) => (
            <div key={k} className="flex justify-between gap-2"><dt className="text-muted">{k}</dt><dd className="font-medium">{v}</dd></div>
          ))}
        </dl>
      </div>
      <div className="card p-4 md:col-span-2">
        <h3 className="mb-2 font-display font-semibold">Apps & tools by purpose</h3>
        {(shop.apps ?? []).length ? (
          <dl className="space-y-2 text-sm">
            {Object.entries((shop.apps as string[]).reduce((m: Record<string, string[]>, a) => { const c = APP_CATEGORY[a] ?? "Other"; (m[c] ??= []).push(a); return m; }, {}))
              .sort(([a], [b]) => a.localeCompare(b)).map(([cat, apps]) => (
                <div key={cat} className="flex flex-wrap items-baseline gap-1.5"><dt className="w-44 shrink-0 text-muted">{cat}</dt>
                  {apps.map((i) => <Link key={i} href={`/shops?app=${encodeURIComponent(i)}`} className="chip bg-paper text-[12px] hover:bg-line">{i}</Link>)}</div>
              ))}
          </dl>
        ) : <p className="text-sm text-muted">Nothing detected.</p>}
      </div>
      {block("Ad pixels & payments", shop.tech ?? [])}
    </div>
  );
}

async function Similar({ id }: { id: number }) {
  const rows = await similarShops(id);
  if (!rows.length) return <Empty title="No similar shops yet">As more shops are collected, close matches show up here.</Empty>;
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {rows.map((s) => (
        <Link key={s.id} href={`/shops/${s.id}`} className="card flex items-center gap-3 p-3 hover:border-ink">
          <ShopBadge domain={s.domain} size={36} />
          <div className="min-w-0 flex-1">
            <div className="truncate font-semibold">{s.name ?? s.domain}</div>
            <div className="truncate text-xs text-muted">{s.niche ?? "–"} · {fmtNum(s.product_count)} products · {s.active_ads} ads</div>
          </div>
          <GrowthPill score={s.growth_score} />
        </Link>
      ))}
    </div>
  );
}
