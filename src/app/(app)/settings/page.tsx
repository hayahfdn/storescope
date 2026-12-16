import { PageHeader, Tabs } from "@/components/ui";
import { addSearchAction, deleteSearchAction, logoutAction, runStepAction, toggleSearchAction } from "@/lib/actions";
import { ago, sp, type SP } from "@/lib/format";
import { settingsData } from "@/lib/queries";

export const metadata = { title: "Data & settings" };
export const maxDuration = 300;

const STEPS: [string, string][] = [["discover-ads", "Find new ads"], ["tracked-ads", "Refresh tracked brands' ads"], ["scan-shops", "Scan shops"], ["traffic", "Update traffic ranks"], ["trustpilot", "Update Trustpilot"], ["finalize", "Recalculate estimates & alerts"]];

export default async function SettingsPage({ searchParams }: PageProps<"/settings">) {
  const params = (await searchParams) as SP;
  const tab = sp(params, "tab") ?? "sources";
  const { searches, usage, runs } = await settingsData();
  const cap = Number(process.env.APIFY_MONTHLY_USD ?? 4.5);
  const thisMonth = usage.find((u) => u.month === new Date().toISOString().slice(0, 7));
  return (
    <>
      <PageHeader title="Data & settings" subtitle="What the daily job collects, what it costs, and how numbers are calculated."
        actions={process.env.APP_PASSWORD ? <form action={logoutAction}><button className="btn-ghost">Log out</button></form> : null} />
      <Tabs base="/settings" params={params} active={tab} tabs={[["sources", "Ad discovery"], ["budget", "Budget"], ["runs", "Job history"], ["method", "How estimates work"], ["api", "API, extension & AI"]]} />

      {tab === "sources" && (
        <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
          <div className="card overflow-x-auto">
            <table className="w-full">
              <thead className="border-b border-line"><tr><th className="th">Keyword</th><th className="th">Platform</th><th className="th">Country</th><th className="th">Last run</th><th className="th"></th></tr></thead>
              <tbody>
                {searches.length === 0 && <tr><td colSpan={5} className="td py-8 text-center text-muted">No keywords yet. Add a few niche words like “posture corrector” or “pet hair remover”.</td></tr>}
                {searches.map((s) => (
                  <tr key={s.id} className={`border-b border-line last:border-0 ${s.enabled ? "" : "opacity-50"}`}>
                    <td className="td font-medium">{s.query}</td><td className="td capitalize">{s.platform}</td><td className="td">{s.country}</td>
                    <td className="td text-xs text-muted">{s.last_run ? ago(s.last_run) : "never"}</td>
                    <td className="td"><div className="flex justify-end gap-2 text-xs">
                      <form action={toggleSearchAction}><input type="hidden" name="id" value={s.id} /><button className="text-muted hover:text-ink">{s.enabled ? "Pause" : "Resume"}</button></form>
                      <form action={deleteSearchAction}><input type="hidden" name="id" value={s.id} /><button className="text-muted hover:text-signal">Delete</button></form>
                    </div></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <form action={addSearchAction} className="card h-fit space-y-3 p-4">
            <h3 className="font-display font-semibold">Add keywords</h3>
            <p className="text-xs text-muted">Each day the job searches a few keywords in rotation, saves the ads it finds, and adds any Shopify store they link to.</p>
            <textarea name="query" required rows={4} placeholder={"one per line\nposture corrector\nlED face mask"} className="input" />
            <div className="grid grid-cols-2 gap-2">
              <select name="platform" className="input"><option value="meta">Meta</option><option value="tiktok">TikTok</option><option value="google">Google &amp; YouTube</option><option value="snap">Snapchat (free)</option><option value="linkedin">LinkedIn</option><option value="pinterest">Pinterest</option></select>
              <input name="country" placeholder="ALL or US" className="input" />
            </div>
            <button className="btn-primary w-full">Add</button>
          </form>
        </div>
      )}

      {tab === "budget" && (
        <div className="space-y-4">
          <div className="card p-4">
            <h3 className="font-display font-semibold">Ad scraping spend this month</h3>
            <div className="mt-2 h-3 overflow-hidden rounded-full bg-paper">
              <div className="h-full bg-signal" style={{ width: `${Math.min(100, (Number(thisMonth?.apify_usd ?? 0) / cap) * 100)}%` }} />
            </div>
            <p className="mt-2 text-sm">${Number(thisMonth?.apify_usd ?? 0).toFixed(2)} of ${cap.toFixed(2)} cap · {thisMonth?.apify_results ?? 0} ads fetched. The job stops calling Apify when the cap is reached.</p>
          </div>
          <div className="card p-4 text-sm">
            <h3 className="mb-2 font-display font-semibold">Monthly running cost</h3>
            <table className="w-full">
              <tbody>
                {[["App hosting + daily jobs (Vercel Hobby)", "$0"], ["Database (Supabase free, 500 MB)", "$0"], ["Shopify catalogs, traffic ranks, Trustpilot", "$0"], ["Ad scraping (Apify, capped)", `≤ $${cap.toFixed(2)}`]].map(([k, v]) => (
                  <tr key={k} className="border-b border-line last:border-0"><td className="py-1.5">{k}</td><td className="py-1.5 text-right font-medium">{v}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === "runs" && (
        <>
        <div className="card mb-4 p-4">
          <h3 className="font-display font-semibold">Run a step now</h3>
          <p className="mb-3 text-xs text-muted">These run automatically every day. Each takes up to 5 minutes; keep the page open.</p>
          <div className="flex flex-wrap gap-2">
            {STEPS.map(([k, l]) => (
              <form key={k} action={runStepAction}><input type="hidden" name="step" value={k} /><button className="btn-ghost">{l}</button></form>
            ))}
          </div>
        </div>
        <div className="card overflow-x-auto">
          <table className="w-full">
            <thead className="border-b border-line"><tr><th className="th">Job</th><th className="th">Started</th><th className="th">Result</th><th className="th">Details</th></tr></thead>
            <tbody>
              {runs.length === 0 && <tr><td colSpan={4} className="td py-8 text-center text-muted">The daily job has not run yet.</td></tr>}
              {runs.map((r) => (
                <tr key={r.id} className="border-b border-line last:border-0">
                  <td className="td font-medium">{r.job}</td><td className="td text-xs text-muted">{ago(r.started_at)}</td>
                  <td className="td">{r.ok == null ? <span className="chip bg-amber-soft text-amber">running</span> : r.ok ? <span className="chip bg-mint-soft text-mint">ok</span> : <span className="chip bg-signal-soft text-signal">failed</span>}</td>
                  <td className="td max-w-[600px] truncate font-mono text-xs text-muted">{r.error ?? JSON.stringify(r.stats)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        </>
      )}

      {tab === "method" && (
        <div className="card max-w-3xl space-y-3 p-5 text-sm leading-relaxed">
          <h3 className="font-display text-lg font-semibold">Where the numbers come from</h3>
          <p><b>Products, prices, launches</b> come straight from each store&apos;s public Shopify product feed, checked daily. <b>Best-seller rank</b> is the store&apos;s own “best selling” sort order.</p>
          <p><b>Traffic</b> combines two free rankings: the Tranco top-1M list (visits ≈ 40 billion ÷ rank) and Google&apos;s Chrome UX Report top-sites buckets, which come from real Chrome users. Stores outside both are shown as “Small”.</p>
          <p><b>Stock activity</b> is a direct sales signal. Every scan compares each product&apos;s inventory and update time with the day before; a change usually means an order. Store-wide bulk edits are ignored.</p>
          <p><b>Revenue estimate</b> blends two independent signals when both exist (geometric mean): traffic-based orders (visits × 1.6% conversion) and stock-activity orders. Average order value = average price × 1.35. The shop page shows which basis was used. It is split across products by best-seller rank, stock activity and ads. Treat it as a ranking signal, not an accounting figure.</p>
          <p><b>New reviews</b> are counted on each store&apos;s best sellers (tracked brands daily, others weekly) from the product page&apos;s review data (Judge.me, Loox, Okendo, Yotpo, Stamped, Shopify reviews). About 1 in 40 orders leaves a review, so review growth is a third independent sales signal and is blended into the revenue estimate.</p>
          <p><b>Ad views and spend</b> use the best figure each library publishes, in this order: a published spend range; published impressions (TikTok, Google/YouTube, LinkedIn, Snapchat publish these for EU ads) × the platform&apos;s typical CPM (Meta $11, TikTok $7, Google $5, YouTube $9, Snapchat $6, Pinterest $6, LinkedIn $35); EU reach × 1.5 impressions per person × CPM; otherwise days running × $8 × √copies. Each ad shows which basis was used. Countries, run dates, last-shown date, per-country reach and age/gender breakdowns are stored whenever a library publishes them. <b>Scaling</b> counts the copies an ad gained in the last 7 days. Est. ROAS = estimated revenue ÷ estimated ad spend.</p>
          <p><b>Store age</b> comes from the Internet Archive&apos;s first capture of the domain and the oldest product in the feed. <b>Location and shipping countries</b> come from the store&apos;s public Shopify meta file.</p>
          <p><b>Growth score</b> (0 to 100, 50 = flat) compares traffic rank, active ads and catalog size with about 30 days ago.</p>
          <p><b>Ads</b> come from the public Meta, TikTok, Google/YouTube, LinkedIn and Pinterest ad libraries (via Apify, within the monthly cap) and Snapchat&apos;s free official Ads Gallery. Meta shares reach and spend only for ads shown in the EU and UK. “Copies” is how many near-identical versions Meta groups together; many copies and long run times usually mean an ad is profitable.</p>
        </div>
      )}

      {tab === "api" && (
        <div className="card max-w-3xl space-y-3 p-5 text-sm leading-relaxed">
          <h3 className="font-display text-lg font-semibold">Chrome extension</h3>
          <p>The StoreScope extension shows this app&apos;s data for whatever store you are browsing, and saves or tracks it in one click. To install it, <a className="font-semibold text-signal underline" href="/storescope-extension.zip" download>download the extension</a> and unzip it, open <code className="rounded bg-paper px-1">chrome://extensions</code>, turn on Developer mode, choose “Load unpacked” and pick the unzipped <code className="rounded bg-paper px-1">storescope-extension</code> folder. Then open the extension&apos;s settings (gear icon) and paste the key below. From version 0.3 the extension loads its panel from this app, so new features appear automatically after every update; you only reinstall if the extension itself changes.</p>
          {process.env.API_KEY ? (
            <label className="block">
              <span className="label">Your API key (keep it private)</span>
              <input className="input mt-1 w-full font-mono text-xs" readOnly defaultValue={process.env.API_KEY} />
            </label>
          ) : <p className="text-amber-700">Set <code>API_KEY</code> in your Vercel env vars first.</p>}
          <h3 className="pt-2 font-display text-lg font-semibold">REST API</h3>
          <p>Send <code className="rounded bg-paper px-1">Authorization: Bearer &lt;API_KEY&gt;</code> (set <code>API_KEY</code> in your Vercel env vars).</p>
          <pre className="overflow-x-auto rounded-lg bg-ink p-3 font-mono text-xs text-white">{`GET /api/v1/shops?q=&niche=&sort=growth&page=1
GET /api/v1/shops/{id}
GET /api/v1/products?q=&days=30&sort=revenue
GET /api/v1/ads?q=&platform=meta&status=active&minDays=14
GET /api/v1/advertisers?q=
GET /api/v1/lookup?domain=store.com      (used by the extension)
POST /api/v1/lookup {"domain","action":"save|track|untrack|rescan"}`}</pre>
          <h3 className="pt-2 font-display text-lg font-semibold">Connect Claude or other AI tools (MCP)</h3>
          <p>Add a custom connector pointing at <code className="rounded bg-paper px-1">https://&lt;your-app&gt;/api/mcp?key=&lt;API_KEY&gt;</code>. It offers tools to search shops, products, ads and advertisers.</p>
        </div>
      )}
    </>
  );
}
