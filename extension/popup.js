// StoreScope extension popup: shows StoreScope data for the store in the current tab.
const DEFAULT_APP = "https://storescope-blond.vercel.app";
const $ = (id) => document.getElementById(id);

let cfg = { appUrl: DEFAULT_APP, apiKey: "" };
let page = null; // what we detected on the open tab
let data = null; // what the app returned
let live = null; // read straight from the store in the tab

// ---------- helpers ----------
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const num = (v) => (v == null || v === "" ? null : Number(v));
function compact(v) {
  const n = num(v);
  if (n == null || Number.isNaN(n)) return "–";
  return new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: n < 1000 ? 0 : 1 }).format(n);
}
function money(v, cur) {
  const n = num(v);
  if (n == null || Number.isNaN(n)) return "–";
  try {
    return new Intl.NumberFormat("en", { style: "currency", currency: cur || "USD", notation: n >= 10000 ? "compact" : "standard", maximumFractionDigits: n >= 100 ? 0 : 2 }).format(n);
  } catch {
    return "$" + compact(n);
  }
}
function trafficLabel(shop) {
  const v = num(shop.est_monthly_visits);
  return v ? compact(v) + "/mo" : "–";
}
const PLATFORM_NAMES = { meta: "Meta", tiktok: "TikTok", google: "Google", snap: "Snapchat", linkedin: "LinkedIn", pinterest: "Pinterest" };
const platformName = (a) => (a.platform === "google" && a.media_type === "video" ? "YouTube" : PLATFORM_NAMES[a.platform] || a.platform);
const BASIS = { "traffic+stock": "traffic + stock tracking", traffic: "traffic rank", stock: "stock tracking", ads: "ad activity only (rough)" };
function growthPill(score) {
  const g = num(score);
  if (g == null) return "";
  const cls = g >= 55 ? "up" : g <= 45 ? "down" : "flat";
  return `<span class="pill ${cls}">growth ${Math.round(g)}</span>`;
}
function daysSince(d) {
  if (!d) return null;
  return Math.max(0, Math.round((Date.now() - new Date(d).getTime()) / 86400000));
}
const thumb = (u) => (/cdn\.shopify\.com|\/cdn\/shop\//.test(u) ? u + (u.includes("?") ? "&" : "?") + "width=80" : u);
const appLink = (path) => cfg.appUrl.replace(/\/+$/, "") + path;

function setStatus(text, isError = false) {
  const el = $("status");
  el.textContent = text || "";
  el.hidden = !text;
  el.className = "status " + (isError ? "err" : "muted");
}

// ---------- settings ----------
async function loadSettings() {
  const s = await chrome.storage.local.get(["appUrl", "apiKey"]);
  cfg = { appUrl: s.appUrl || DEFAULT_APP, apiKey: s.apiKey || "" };
  $("app-url").value = cfg.appUrl;
  $("api-key").value = cfg.apiKey;
}
function showSettings(show) {
  $("settings").hidden = !show;
  $("main").hidden = show;
}
$("gear").addEventListener("click", () => showSettings($("settings").hidden));
$("save-settings").addEventListener("click", async () => {
  const appUrl = $("app-url").value.trim().replace(/\/+$/, "") || DEFAULT_APP;
  const apiKey = $("api-key").value.trim();
  await chrome.storage.local.set({ appUrl, apiKey });
  cfg = { appUrl, apiKey };
  $("settings-msg").textContent = "Saved";
  showSettings(false);
  lookup();
});

// ---------- detect the store in the current tab ----------
function detectInPage() {
  // Runs inside the page (MAIN world) so it can read window.Shopify.
  const S = window.Shopify;
  const meta = (n) => document.querySelector(`meta[property="${n}"],meta[name="${n}"]`)?.content || null;
  return {
    host: location.hostname,
    origin: location.origin,
    title: meta("og:site_name") || document.title,
    isShopify: !!(S && (S.shop || S.theme)) || !!document.querySelector('link[href*="cdn.shopify.com"],script[src*="cdn.shopify.com"]'),
    myshopify: S?.shop || null,
    theme: S?.theme?.schema_name || S?.theme?.name || null,
    currency: S?.currency?.active || null,
    country: S?.country || null,
  };
}

async function liveScanInPage() {
  // Runs inside the store's page: reads the store's own public Shopify endpoints (same origin, no API key needed).
  const get = async (u, type = "json") => {
    try { const r = await fetch(u, { credentials: "omit" }); if (!r.ok) return null; return type === "json" ? await r.json() : await r.text(); }
    catch { return null; }
  };
  const [meta, p1, bs] = await Promise.all([
    get("/meta.json"), get("/products.json?limit=250"), get("/collections/all?sort_by=best-selling", "text"),
  ]);
  const products = (p1 && p1.products) || [];
  const handles = [];
  if (bs) {
    const seen = new Set();
    for (const m of bs.matchAll(/href=["'](?:https?:\/\/[^"']+)?(?:\/[a-z]{2}(?:-[a-z]{2})?)?(?:\/collections\/[^/"']+)?\/products\/([a-z0-9\-_%]+)/gi)) {
      const h = decodeURIComponent(m[1].toLowerCase());
      if (!seen.has(h)) { seen.add(h); handles.push(h); }
    }
  }
  const slim = (p) => {
    const prices = (p.variants || []).map((v) => Number(v.price)).filter((n) => !isNaN(n));
    return {
      title: p.title, handle: p.handle, price: prices.length ? Math.min(...prices) : null,
      compare: (p.variants || []).map((v) => Number(v.compare_at_price)).find((n) => n > 0) || null,
      image: p.images && p.images[0] ? p.images[0].src : null, created: p.created_at, updated: p.updated_at,
      inStock: (p.variants || []).some((v) => v.available !== false),
    };
  };
  const all = products.map(slim);
  const byHandle = new Map(all.map((p) => [p.handle, p]));
  const prices = all.map((p) => p.price).filter((n) => n != null);
  const created = all.map((p) => p.created).filter(Boolean).sort();
  const dayMs = 86400000;
  return {
    meta: meta ? { name: meta.name, city: meta.city, country: meta.country, currency: meta.currency, shipsTo: (meta.ships_to_countries || []).length, published: meta.published_products_count, myshopify: meta.myshopify_domain } : null,
    count: products.length, more: products.length === 250,
    minPrice: prices.length ? Math.min(...prices) : null, maxPrice: prices.length ? Math.max(...prices) : null,
    avgPrice: prices.length ? prices.reduce((a, b) => a + b, 0) / prices.length : null,
    oldest: created[0] || null,
    onSale: all.filter((p) => p.compare && p.price && p.compare > p.price).length,
    outOfStock: all.filter((p) => !p.inStock).length,
    new30: all.filter((p) => p.created && Date.now() - new Date(p.created).getTime() < 30 * dayMs).length,
    updated7: all.filter((p) => p.updated && Date.now() - new Date(p.updated).getTime() < 7 * dayMs).length,
    bestSellers: handles.map((h) => byHandle.get(h)).filter(Boolean).slice(0, 6),
    newest: [...all].sort((a, b) => String(b.created).localeCompare(String(a.created))).slice(0, 5),
  };
}

async function liveScan() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  try {
    const [res] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, world: "MAIN", func: liveScanInPage });
    return res?.result || null;
  } catch {
    return null;
  }
}

async function detectTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.url || !/^https?:/.test(tab.url)) return null;
  try {
    const [res] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, world: "MAIN", func: detectInPage });
    return res?.result || null;
  } catch {
    const u = new URL(tab.url);
    return { host: u.hostname, origin: u.origin, title: tab.title, isShopify: null };
  }
}

// ---------- talk to the app ----------
async function api(method, body) {
  const domains = [page.host, page.myshopify].filter(Boolean);
  const url = appLink("/api/v1/lookup") + (method === "GET" ? "?domain=" + encodeURIComponent(domains.join(",")) : "");
  const res = await fetch(url, {
    method,
    headers: { authorization: "Bearer " + cfg.apiKey, ...(body ? { "content-type": "application/json" } : {}) },
    body: body ? JSON.stringify({ ...body, domain: page.host, also: page.myshopify ? [page.myshopify] : [] }) : undefined,
  });
  if (res.status === 401) throw new Error("The API key was not accepted. Check it in settings.");
  if (!res.ok) throw new Error("StoreScope answered with an error (" + res.status + ").");
  return res.json();
}

async function lookup() {
  if (!cfg.apiKey) {
    setStatus("Add your StoreScope API key to get started.");
    $("content").innerHTML = "";
    showSettings(true);
    return;
  }
  setStatus("Looking up this store…");
  try {
    data = await api("GET");
    render();
  } catch (e) {
    setStatus(e.message || "Could not reach StoreScope.", true);
  }
}

async function act(action, button) {
  const label = button.textContent;
  button.disabled = true;
  button.textContent = action === "save" || action === "rescan" ? "Scanning store…" : "Saving…";
  try {
    data = await api("POST", { action });
    render();
  } catch (e) {
    setStatus(e.message, true);
    button.disabled = false;
    button.textContent = label;
  }
}

// ---------- render ----------
function ageText(d) {
  if (!d) return "–";
  const months = Math.round((Date.now() - new Date(d).getTime()) / (30.4 * 86400000));
  return months < 1 ? "new" : months < 24 ? months + " mo" : (months / 12).toFixed(1) + " yrs";
}

function liveSection(cur) {
  if (!live || (!live.count && !live.meta)) return "";
  const m = live.meta || {};
  const c = cur || m.currency || "USD";
  const items = (list, sub) => list.map((p) => `
      <a class="item" href="${esc(page.origin + "/products/" + p.handle)}" target="_blank">
        ${p.image ? `<img class="thumb" src="${esc(thumb(p.image))}" alt="" loading="lazy" />` : `<span class="thumb"></span>`}
        <span class="item-body"><span class="item-title">${esc(p.title)}</span><span class="item-sub">${sub(p)}</span></span>
      </a>`).join("");
  return `
    <h3>Live from the store</h3>
    <div class="stats">
      <div class="stat"><span>Products</span><b>${compact(m.published ?? live.count)}${live.more && !m.published ? "+" : ""}</b></div>
      <div class="stat"><span>Price range</span><b>${live.minPrice != null ? money(live.minPrice, c) + "–" + money(live.maxPrice, c) : "–"}</b></div>
      <div class="stat"><span>Catalog age</span><b>${ageText(live.oldest)}</b></div>
      <div class="stat"><span>New (30d)</span><b>${live.new30}</b></div>
      <div class="stat"><span>Changed (7d)</span><b>${live.updated7}</b></div>
      <div class="stat"><span>On sale</span><b>${live.onSale}</b></div>
    </div>
    ${m.country || m.city || m.shipsTo ? `<p class="muted" style="margin:6px 0 0">${[m.city, m.country].filter(Boolean).map(esc).join(", ")}${m.shipsTo ? ` · ships to ${m.shipsTo} countries` : ""}${live.outOfStock ? ` · ${live.outOfStock} sold out` : ""}</p>` : ""}
    ${live.bestSellers.length ? `<h3>Best sellers (store's own ranking)</h3><div class="list">${items(live.bestSellers, (p) => money(p.price, c) + (p.compare && p.compare > p.price ? ` <s>${money(p.compare, c)}</s>` : "") + (p.inStock ? "" : " · sold out"))}</div>` : ""}
    ${live.newest.length ? `<h3>Newest products</h3><div class="list">${items(live.newest, (p) => money(p.price, c) + " · added " + (p.created ? new Date(p.created).toLocaleDateString() : "?"))}</div>` : ""}`;
}

function renderHeader() {
  const s = data?.shop;
  $("site-name").textContent = s?.name || live?.meta?.name || page.title || page.host;
  const bits = [page.host];
  if (page.isShopify === true || s?.is_shopify) bits.push("Shopify");
  else if (page.isShopify === false && !s) bits.push("not detected as Shopify");
  $("site-meta").textContent = bits.join(" · ");
}

function render() {
  renderHeader();
  const c = $("content");
  const open = $("open-app");
  if (!data?.found) {
    open.hidden = true;
    setStatus("");
    const shopifyNote = page.isShopify === false ? `<p class="muted">This doesn't look like a Shopify store, so product data may be limited.</p>` : "";
    const live = [page.theme && `Theme: ${esc(page.theme)}`, page.currency && `Currency: ${esc(page.currency)}`, page.country && `Country: ${esc(page.country)}`].filter(Boolean);
    c.innerHTML = `
      <div class="empty">
        <p><b>Not in your StoreScope yet.</b></p>
        ${live.length ? `<p class="muted">${live.join(" · ")}</p>` : ""}
        ${shopifyNote}
        <div class="actions"><button class="btn primary" data-act="save">Save store</button><button class="btn signal" data-act="track">Save &amp; track</button></div>
      </div>${liveSection()}`;
    bind();
    return;
  }

  const { shop, adStats, bestSellers = [], ads = { total: 0, rows: [] } } = data;
  open.hidden = false;
  open.href = appLink("/shops/" + shop.id);
  const checked = shop.last_checked ? `Checked ${daysSince(shop.last_checked) === 0 ? "today" : daysSince(shop.last_checked) + "d ago"}` : "Not scanned yet";
  setStatus(shop.check_error ? "Last scan failed: " + shop.check_error : checked, !!shop.check_error);
  const apps = Array.isArray(shop.apps) ? shop.apps : [];
  const cur = shop.currency || "USD";

  c.innerHTML = `
    <div class="stats">
      <div class="stat"><span>Est. revenue</span><b>${money(shop.est_monthly_revenue, cur)}</b></div>
      <div class="stat"><span>Visits</span><b>${trafficLabel(shop)}</b></div>
      <div class="stat"><span>Active ads</span><b>${compact(shop.active_ads ?? adStats?.active ?? 0)}</b></div>
      <div class="stat"><span>Products</span><b>${compact(shop.product_count)}</b></div>
      <div class="stat"><span>Avg price</span><b>${money(shop.avg_price, cur)}</b></div>
      <div class="stat"><span>Trustpilot</span><b>${shop.trustpilot_rating ? Number(shop.trustpilot_rating).toFixed(1) + "★" : "–"}</b></div>
    </div>
    <div class="row" style="margin-top:8px">
      ${growthPill(shop.growth_score)}
      ${shop.niche ? `<span class="chip">${esc(shop.niche)}</span>` : ""}
      ${shop.country ? `<span class="chip">${esc(shop.country)}</span>` : ""}
      ${shop.tracked ? `<span class="pill on">Tracking</span>` : ""}
    </div>
    ${shop.estimate_basis ? `<p class="muted" style="margin:6px 0 0;font-size:11px">Estimate based on ${esc(BASIS[shop.estimate_basis] || shop.estimate_basis)}${shop.store_since ? ` · online since ${new Date(shop.store_since).getFullYear()}` : ""}</p>` : ""}

    <div class="actions">
      ${shop.tracked ? `<button class="btn" data-act="untrack">Stop tracking</button>` : `<button class="btn signal" data-act="track">Track store</button>`}
      <button class="btn" data-act="rescan">Rescan now</button>
    </div>

    <h3>Best sellers</h3>
    ${bestSellers.length ? `<div class="list">${bestSellers.slice(0, 6).map((p) => `
      <a class="item" href="${esc(appLink("/products/" + p.id))}" target="_blank">
        <span class="rank">${p.best_seller_rank ?? "·"}</span>
        ${p.image_url ? `<img class="thumb" src="${esc(thumb(p.image_url))}" alt="" loading="lazy" />` : `<span class="thumb"></span>`}
        <span class="item-body"><span class="item-title">${esc(p.title)}</span>
        <span class="item-sub">${money(p.price, cur)}${p.est_monthly_revenue ? " · ~" + money(p.est_monthly_revenue, cur) + "/mo" : ""}${p.ad_count ? " · " + p.ad_count + " ads" : ""}</span></span>
      </a>`).join("")}</div>` : `<p class="muted">No products yet. Press “Rescan now”.</p>`}

    <h3>Ads ${ads.total ? `<span class="muted">(${ads.total})</span>` : ""}</h3>
    ${ads.rows.length ? `<div class="list">${ads.rows.slice(0, 5).map((a) => `
      <a class="item" href="${esc(appLink("/ads?shop=" + shop.id))}" target="_blank">
        ${a.image_url ? `<img class="thumb" src="${esc(a.image_url)}" alt="" loading="lazy" />` : `<span class="thumb"></span>`}
        <span class="item-body"><span class="item-title">${esc(a.title || a.body || "Ad")}</span>
        <span class="item-sub">${esc(platformName(a))} · ${a.is_active ? "active" : "ended"}${a.start_date ? " · " + daysSince(a.start_date) + " days" : ""}${a.variants > 1 ? " · " + a.variants + " copies" : ""}</span></span>
      </a>`).join("")}</div>` : `<p class="muted">No ads found for this store yet. Tracking it adds it to the daily ad check.</p>`}

    <h3>Theme &amp; apps</h3>
    <div class="chips">
      ${shop.theme_name || page.theme ? `<span class="chip"><b>Theme:</b> ${esc(shop.theme_name || page.theme)}</span>` : ""}
      ${apps.map((a) => `<span class="chip">${esc(a)}</span>`).join("")}
      ${!apps.length && !shop.theme_name && !page.theme ? `<span class="muted">Nothing detected yet.</span>` : ""}
    </div>
    ${liveSection(cur)}`;
  bind();
}

function bind() {
  document.querySelectorAll("[data-act]").forEach((b) => b.addEventListener("click", () => act(b.dataset.act, b)));
  document.querySelectorAll("img.thumb").forEach((img) => img.addEventListener("error", () => (img.style.visibility = "hidden")));
}

// ---------- start ----------
(async function init() {
  await loadSettings();
  page = await detectTab();
  if (!page) {
    $("site-name").textContent = "Open a store's website";
    $("site-meta").textContent = "";
    setStatus("StoreScope works on regular web pages, like a Shopify store's homepage.");
    return;
  }
  renderHeader();
  const livePromise = page.isShopify === false ? Promise.resolve(null) : liveScan();
  await lookup();
  live = await livePromise;
  if (live) {
    if (data) render();
    else { renderHeader(); $("content").insertAdjacentHTML("beforeend", liveSection()); bind(); }
  }
})();
