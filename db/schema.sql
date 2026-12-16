-- StoreScope schema (Postgres 15+). Idempotent: safe to run repeatedly.

create table if not exists shops (
  id              bigserial primary key,
  domain          text not null unique,
  name            text,
  description     text,
  logo_url        text,
  is_shopify      boolean,
  currency        text,
  country         text,
  language        text,
  niche           text,
  theme_name      text,
  apps            jsonb not null default '[]',
  tech            jsonb not null default '[]',
  socials         jsonb not null default '{}',
  product_count   int,
  min_price       numeric,
  max_price       numeric,
  avg_price       numeric,
  traffic_rank    int,
  trustpilot_rating numeric,
  trustpilot_reviews int,
  active_ads      int not null default 0,
  total_ads       int not null default 0,
  est_monthly_revenue numeric,
  growth_score    numeric,
  source          text not null default 'manual',
  first_seen      timestamptz not null default now(),
  last_checked    timestamptz,
  check_error     text
);
create index if not exists shops_niche_idx on shops (niche);
create index if not exists shops_country_idx on shops (country);

create table if not exists shop_snapshots (
  shop_id       bigint not null references shops(id) on delete cascade,
  day           date not null default current_date,
  product_count int,
  active_ads    int,
  traffic_rank  int,
  est_monthly_revenue numeric,
  avg_price     numeric,
  primary key (shop_id, day)
);

create table if not exists products (
  id              bigint primary key,           -- Shopify product id
  shop_id         bigint not null references shops(id) on delete cascade,
  handle          text not null,
  title           text not null,
  product_type    text,
  vendor          text,
  tags            text[] not null default '{}',
  price           numeric,
  compare_at_price numeric,
  image_url       text,
  variants_count  int,
  available       boolean,
  published_at    timestamptz,
  created_at      timestamptz,
  updated_at      timestamptz,
  first_seen      timestamptz not null default now(),
  last_seen       timestamptz not null default now(),
  best_seller_rank int,
  ad_count        int not null default 0,
  est_monthly_units numeric,
  est_monthly_revenue numeric
);
create index if not exists products_shop_idx on products (shop_id);
create index if not exists products_rev_idx on products (est_monthly_revenue desc nulls last);
create index if not exists products_pub_idx on products (published_at desc);

create table if not exists product_snapshots (
  product_id     bigint not null references products(id) on delete cascade,
  day            date not null default current_date,
  price          numeric,
  best_seller_rank int,
  available      boolean,
  primary key (product_id, day)
);

create table if not exists advertisers (
  id            text primary key,               -- '<platform>:<page id>'
  platform      text not null,
  name          text,
  page_url      text,
  avatar_url    text,
  followers     int,
  shop_id       bigint references shops(id) on delete set null,
  total_ads     int not null default 0,
  active_ads    int not null default 0,
  first_seen    timestamptz not null default now(),
  last_seen     timestamptz not null default now()
);
create index if not exists advertisers_shop_idx on advertisers (shop_id);

create table if not exists ads (
  id            text primary key,               -- '<platform>:<ad id>'
  platform      text not null,                  -- meta | tiktok | google
  advertiser_id text references advertisers(id) on delete set null,
  shop_id       bigint references shops(id) on delete set null,
  product_id    bigint references products(id) on delete set null,
  body          text,
  title         text,
  cta           text,
  link_url      text,
  landing_domain text,
  media_type    text,                           -- image | video | carousel | text
  image_url     text,
  video_url     text,
  platforms     text[] not null default '{}',
  countries     text[] not null default '{}',
  start_date    date,
  end_date      date,
  is_active     boolean not null default true,
  variants      int not null default 1,         -- number of copies Meta groups together
  eu_reach      bigint,
  spend_low     numeric,
  spend_high    numeric,
  likes         int,
  views         bigint,
  first_seen    timestamptz not null default now(),
  last_seen     timestamptz not null default now(),
  raw           jsonb
);
create index if not exists ads_shop_idx on ads (shop_id);
create index if not exists ads_adv_idx on ads (advertiser_id);
create index if not exists ads_start_idx on ads (start_date);
create index if not exists ads_domain_idx on ads (landing_domain);

create table if not exists folders (
  id         bigserial primary key,
  name       text not null,
  created_at timestamptz not null default now()
);
create table if not exists folder_items (
  folder_id  bigint not null references folders(id) on delete cascade,
  item_type  text not null,                     -- shop | product | ad
  item_id    text not null,
  added_at   timestamptz not null default now(),
  primary key (folder_id, item_type, item_id)
);

create table if not exists tracked_shops (
  shop_id    bigint primary key references shops(id) on delete cascade,
  added_at   timestamptz not null default now()
);

create table if not exists alerts (
  id         bigserial primary key,
  shop_id    bigint not null references shops(id) on delete cascade,
  kind       text not null,                     -- new_product | price_change | ad_surge | new_ads | removed_product
  message    text not null,
  data       jsonb,
  created_at timestamptz not null default now(),
  seen       boolean not null default false
);
create index if not exists alerts_created_idx on alerts (created_at desc);

create table if not exists ad_searches (           -- keywords the daily job searches for new ads
  id         bigserial primary key,
  platform   text not null default 'meta',
  query      text not null,
  country    text not null default 'ALL',
  enabled    boolean not null default true,
  last_run   timestamptz,
  unique (platform, query, country)
);

create table if not exists collector_runs (
  id         bigserial primary key,
  job        text not null,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  ok         boolean,
  stats      jsonb,
  error      text
);

create table if not exists api_usage (           -- tracks paid scraping spend to stay in budget
  month      text primary key,                  -- 'YYYY-MM'
  apify_results int not null default 0,
  apify_usd  numeric not null default 0
);

-- Landing pages: every distinct ad destination URL with its ad stats.
create or replace view landing_pages as
select
  split_part(split_part(a.link_url, '?', 1), '#', 1) as url,
  min(a.landing_domain) as domain,
  max(a.shop_id) as shop_id,
  max(a.product_id) as product_id,
  count(*) as ad_count,
  count(*) filter (where a.is_active) as active_ads,
  min(a.start_date) as first_ad,
  max(a.start_date) as latest_ad,
  sum(a.variants) as variants,
  sum(a.eu_reach) as eu_reach
from ads a
where a.link_url is not null and a.link_url <> ''
group by 1;

-- v0.3: richer free signals (Shopify meta.json, Wayback, CrUX, stock/update tracking)
alter table shops add column if not exists myshopify_domain text;
alter table shops add column if not exists city text;
alter table shops add column if not exists ships_to int;
alter table shops add column if not exists published_products int;
alter table shops add column if not exists crux_rank int;               -- Chrome UX Report popularity bucket (1000 … 1000000)
alter table shops add column if not exists store_since date;            -- first Wayback Machine capture
alter table shops add column if not exists oldest_product date;         -- earliest product creation date in the catalog
alter table shops add column if not exists traffic_checked timestamptz;
alter table shops add column if not exists trustpilot_checked timestamptz;
alter table shops add column if not exists sales_activity numeric;      -- product stock/update events in the last 30 days
alter table shops add column if not exists est_monthly_orders numeric;
alter table shops add column if not exists estimate_basis text;         -- which signals the revenue estimate used
alter table shops add column if not exists est_monthly_visits numeric;
alter table shop_snapshots add column if not exists sales_activity numeric;
alter table shop_snapshots add column if not exists crux_rank int;
alter table product_snapshots add column if not exists updated_at timestamptz;
alter table product_snapshots add column if not exists variants_available int;
alter table product_snapshots add column if not exists changed boolean;      -- stock or product data changed since the previous scan
alter table products add column if not exists variants_available int;
alter table products add column if not exists activity_30d int;         -- days in the last 30 with a stock/update change
alter table products add column if not exists last_activity timestamptz;
alter table tracked_shops add column if not exists extras_checked timestamptz; -- last TikTok/Google/Snap/Pinterest/LinkedIn refresh
create unique index if not exists shops_myshopify_idx on shops (myshopify_domain) where myshopify_domain is not null;

-- Starter keywords for ad discovery, added only when the list is empty.
insert into ad_searches (platform, query, country)
select 'meta', q, 'ALL'
from unnest(array['free shipping', 'shop now', '50% off', 'limited stock', 'order now']) as q
where not exists (select 1 from ad_searches);

-- v0.4: review-count tracking, ad copy history, ad spend estimates
alter table products add column if not exists review_count int;
alter table products add column if not exists review_rating numeric;
alter table products add column if not exists reviews_30d int;           -- new reviews in the last 30 days (scaled)
alter table product_snapshots add column if not exists review_count int;
alter table shops add column if not exists reviews_checked timestamptz;
alter table shops add column if not exists reviews_30d int;
alter table shops add column if not exists est_ad_spend numeric;          -- estimated monthly ad spend (USD), active ads
alter table shops add column if not exists ad_spend_basis text;
alter table ads add column if not exists est_spend numeric;               -- estimated lifetime spend (USD)
alter table ads add column if not exists est_daily_spend numeric;
alter table ads add column if not exists spend_basis text;                -- reported | reach | runtime
alter table ads add column if not exists variants_7d int;                 -- copies added in the last 7 days
create table if not exists ad_snapshots (
  ad_id     text not null references ads(id) on delete cascade,
  day       date not null default current_date,
  variants  int,
  eu_reach  bigint,
  is_active boolean,
  primary key (ad_id, day)
);

-- v0.5: business behaviour timeline
create table if not exists store_events (
  id        bigserial primary key,
  shop_id   bigint not null references shops(id) on delete cascade,
  day       date not null default current_date,
  kind      text not null,   -- launch | price_up | price_down | sale_start | sale_end | sitewide_sale | sold_out | restock | theme | app_added | app_removed | new_markets | ad_burst | ads_paused | new_platform
  title     text not null,
  detail    jsonb,
  created_at timestamptz not null default now()
);
create unique index if not exists store_events_uniq on store_events (shop_id, day, kind, title);
create index if not exists store_events_day_idx on store_events (day desc);
alter table shop_snapshots add column if not exists on_sale_share numeric;   -- share of products with a compare-at price

-- v0.6: richer ad transparency data
alter table ads add column if not exists impressions_low bigint;
alter table ads add column if not exists impressions_high bigint;
alter table ads add column if not exists est_impressions bigint;         -- best estimate of views across all regions
alter table ads add column if not exists spend_currency text;
alter table ads add column if not exists country_reach jsonb;             -- {"DE": 12000, ...} or shares
alter table ads add column if not exists demographics jsonb;              -- age/gender breakdown when published
alter table ads add column if not exists targeting jsonb;                 -- published targeting (age range, gender, locations)
alter table ads add column if not exists last_shown date;
alter table products add column if not exists est_ad_spend numeric;
alter table shops add column if not exists est_impressions bigint;
alter table shops add column if not exists ads_checked timestamptz;
