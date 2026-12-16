# StoreScope

Personal ecommerce intelligence: find and track Shopify stores, their best-selling products and the ads they run on Meta, TikTok, Google/YouTube, Snapchat, LinkedIn and Pinterest. Built to run for **under $10/month** (normally $0–5).

## Features

| Area | What it does |
| --- | --- |
| **Shops** | Browse every store collected, filter by niche, country, currency, traffic tier, theme, installed app, catalog size, price and active ads. Sort by growth, estimated revenue, ads, traffic, stock activity or store age. |
| **Shop analytics** | Store profile (online since, location, ships-to countries, est. orders, estimate basis), revenue and stock-activity trends, catalog, best sellers, launches, price ranges, theme, apps, pixels, socials, Trustpilot rating, traffic rank trend, ad mix, linked ad accounts, similar shops. |
| **Products** | Winning products across all stores, ranked by estimated sales or by live stock movement ("selling now"), with launch date, discount, ad count, price and rank history. |
| **Ad library** | Ads with creatives, days running, copies (scaling signal), EU reach, format, CTA and landing page. Filters for platform, status, format, run time, niche, country. |
| **Advertisers** | Ad accounts traced back to the store they promote. |
| **Landing pages** | Every URL ads send traffic to, with the product and ad counts behind it. |
| **Brand tracker** | Daily watch on chosen brands: new products, price changes, new ads. |
| **Folders** | Save shops, products and ads into collections. |
| **Tools** | Store inspector, catalog CSV exporter, ad hook generator, break-even ROAS, LTV, ROI and subscription calculators. |
| **Chrome extension** | One-click lookup, live analysis of any Shopify store you browse, and save/track/rescan. Download from Settings. |
| **API & MCP** | REST API and an MCP endpoint so Claude and other AI tools can query your data. |

## How data is collected (and what it costs)

Vercel Cron runs these steps every day (`vercel.json`, each step capped at 5 minutes). For a long one-off run there is also a manual GitHub Actions workflow and `npm run collect`.

1. **Ad discovery** – searches the Meta Ad Library for your keywords through Apify (≈ $0.50 per 1,000 ads), Snapchat's free official Ads Gallery, and one paid extra library per day (TikTok or LinkedIn). New store domains found in ads are added automatically. Spend is capped by `APIFY_MONTHLY_USD`.
2. **Tracked brands' ads** – Meta daily; Google/YouTube, TikTok, Snapchat, Pinterest and LinkedIn weekly per brand.
3. **Shopify scan** – reads each store's public `/products.json`, `/meta.json` (location, ships-to), best-selling order and homepage (theme, apps, pixels), and compares inventory with the day before to count sales signals. Store age from the Internet Archive. Free.
4. **Traffic** (weekly per shop) – free Tranco top-1M rank plus Chrome UX Report top-site buckets.
5. **Trustpilot** (weekly) – public rating.
6. **Estimates and alerts** – revenue/units estimates, growth score, tracker alerts.

| Service | Plan | Cost |
| --- | --- | --- |
| Vercel (app + cron) | Hobby | $0 |
| Supabase Postgres | Free (500 MB) | $0 |
| Apify | Free ($5 credit) | $0 (capped) |

### Honest limits

- **Revenue and units are estimates** (a blend of traffic-based orders and stock-movement orders × average order value, split by best-seller rank, stock activity and ads). Use them to compare stores, not as exact figures.
- **Traffic** is a tier from a public ranking, not analytics data.
- **The shop database grows from your ad keywords and the stores you add**; it does not crawl the whole web.
- **Ad spend/reach** is only published by Meta for ads shown in the EU/UK.

## Setup

1. **Database** – create a free Supabase project. Copy the *Transaction pooler* connection string.
2. **Apify** – create a free account, copy the API token.
3. **Vercel** – import this repo, add env vars `DATABASE_URL` (or connect Supabase under Storage, which sets `POSTGRES_URL`), `APP_PASSWORD`, `API_KEY`, `CRON_SECRET`, `APIFY_TOKEN`.
4. Optional: GitHub secrets `DATABASE_URL` and `APIFY_TOKEN` for the manual full-run workflow.
5. Tables are created automatically on each Vercel build.
6. Open the app › Data & settings › add a few ad keywords, add some stores, then use Data & settings › Job history › Run a step now.

## Local development

```bash
cp .env.example .env.local   # fill DATABASE_URL
npm install
npm run db:migrate
npm run dev
npm run collect               # run the daily job locally (or: npm run collect -- scan-shops estimates)
```
