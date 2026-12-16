// StoreScope extension panel. Served by the app and shown inside the extension popup, so every app deploy
// updates the extension instantly. The extension shell passes the API key and page info, and fetches the
// store's own public pages on request (same origin as the store). All analysis happens here.
(() => {
  const PANEL_VERSION = "2026.12.16-3";
  const $ = (id) => document.getElementById(id);
  let key = "", page = null, shellVersion = "", data = null, live = null, tab = "overview";

  // ---------- messaging with the extension shell ----------
  const pending = new Map();
  let seq = 0;
  const toShell = (msg) => parent.postMessage({ source: "storescope-panel", ...msg }, "*");
  const ask = (type, payload) => new Promise((resolve) => {
    const id = ++seq;
    pending.set(id, resolve);
    toShell({ type, id, ...payload });
    setTimeout(() => { if (pending.has(id)) { pending.delete(id); resolve(null); } }, 25000);
  });
  window.addEventListener("message", (e) => {
    if (e.source !== parent || !e.data || e.data.source !== "storescope-shell") return;
    const m = e.data;
    if (m.type === "init") { key = m.key; page = m.page; shellVersion = m.version || ""; start(); }
    if (m.type === "reply" && pending.has(m.id)) { pending.get(m.id)(m.result); pending.delete(m.id); }
  });
  toShell({ type: "ready" });

  // ---------- helpers ----------
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const num = (v) => (v == null || v === "" || isNaN(Number(v)) ? null : Number(v));
  const compact = (v) => { const n = num(v); return n == null ? "–" : new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: n < 1000 ? 0 : 1 }).format(n); };
  const money = (v, cur) => {
    const n = num(v); if (n == null) return "–";
    try { return new Intl.NumberFormat("en", { style: "currency", currency: cur || "USD", notation: n >= 10000 ? "compact" : "standard", maximumFractionDigits: n >= 100 ? 0 : 2 }).format(n); }
    catch { return "$" + compact(n); }
  };
  const pct = (x) => (x == null ? "–" : Math.round(x * 100) + "%");
  const days = (d) => (d ? Math.max(0, Math.round((Date.now() - new Date(d).getTime()) / 864e5)) : null);
  const ago = (d) => { const n = days(d); return n == null ? "–" : n === 0 ? "today" : n === 1 ? "yesterday" : n < 60 ? n + "d ago" : Math.round(n / 30) + "mo ago"; };
  const thumb = (u) => (/cdn\.shopify\.com|\/cdn\/shop\//.test(u || "") ? u + (u.includes("?") ? "&" : "?") + "width=80" : u);
  const PLATFORM = { meta: "Meta", tiktok: "TikTok", google: "Google", snap: "Snapchat", linkedin: "LinkedIn", pinterest: "Pinterest" };
  const platformName = (a) => (a.platform === "google" && a.media_type === "video" ? "YouTube" : PLATFORM[a.platform] || a.platform);
  const BASIS = { traffic: "traffic", stock: "stock moves", reviews: "new reviews", ads: "ad activity (rough)" };
  const basis = (b) => (b || "").split("+").map((x) => BASIS[x] || x).join(" + ");
  const open = (path) => ask("open", { url: location.origin + path });
  function setStatus(t, err) { const el = $("status"); el.textContent = t || ""; el.hidden = !t; el.className = "status " + (err ? "err" : "muted"); }

  // ---------- app API (same origin) ----------
  async function api(method, body) {
    const domains = [page.host, page.myshopify].filter(Boolean);
    const url = "/api/v1/lookup" + (method === "GET" ? "?domain=" + encodeURIComponent(domains.join(",")) : "");
    const res = await fetch(url, {
      method,
      headers: { authorization: "Bearer " + key, ...(body ? { "content-type": "application/json" } : {}) },
      body: body ? JSON.stringify({ ...body, domain: page.host, also: page.myshopify ? [page.myshopify] : [] }) : undefined,
    });
    if (res.status === 401) throw new Error("The API key was not accepted. Open settings (⚙) and check it.");
    if (!res.ok) throw new Error("StoreScope answered with an error (" + res.status + ").");
    return res.json();
  }

  // ---------- live analysis of the open store (store's own public data) ----------
  async function liveScan() {
    const r = await ask("fetch", { paths: ["/meta.json", "/products.json?limit=250", "/collections/all?sort_by=best-selling", "/"] });
    if (!r) return null;
    const [metaT, prodT, bsT, homeT] = r;
    const parse = (t) => { try { return t ? JSON.parse(t) : null; } catch { return null; } };
    const meta = parse(metaT), products = (parse(prodT) || {}).products || [];
    const handles = [];
    if (bsT) {
      const seen = new Set();
      for (const m of bsT.matchAll(/href=["'](?:https?:\/\/[^"']+)?(?:\/[a-z]{2}(?:-[a-z]{2})?)?(?:\/collections\/[^/"']+)?\/products\/([a-z0-9\-_%]+)/gi)) {
        const h = decodeURIComponent(m[1].toLowerCase()); if (!seen.has(h)) { seen.add(h); handles.push(h); }
      }
    }
    const all = products.map((p) => {
      const pr = (p.variants || []).map((v) => Number(v.price)).filter((n) => !isNaN(n));
      return { title: p.title, handle: p.handle, price: pr.length ? Math.min(...pr) : null,
        compare: (p.variants || []).map((v) => Number(v.compare_at_price)).find((n) => n > 0) || null,
        image: p.images && p.images[0] ? p.images[0].src : null, created: p.created_at, updated: p.updated_at,
        inStock: (p.variants || []).some((v) => v.available !== false), variants: (p.variants || []).length };
    });
    const byHandle = new Map(all.map((p) => [p.handle, p]));
    const prices = all.map((p) => p.price).filter((n) => n != null && n > 0).sort((a, b) => a - b);
    const sale = all.filter((p) => p.compare && p.price && p.compare > p.price);
    const created = all.map((p) => p.created).filter(Boolean).sort();
    const months = Array.from({ length: 12 }, (_, i) => { const d = new Date(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() - 11 + i); return d.toISOString().slice(0, 7); });
    const launches = months.map((m) => all.filter((p) => (p.created || "").startsWith(m)).length);
    const charm = prices.filter((p) => /\.(9\d|95)$/.test(p.toFixed(2))).length;
    let stack = null;
    if (homeT) {
      try {
        const res = await fetch("/api/v1/lookup", { method: "POST", headers: { authorization: "Bearer " + key, "content-type": "application/json" },
          body: JSON.stringify({ action: "analyze", domain: page.host, html: homeT.slice(0, 1_500_000) }) });
        if (res.ok) stack = await res.json();
      } catch { /* optional */ }
    }
    return {
      meta: meta ? { name: meta.name, city: meta.city, country: meta.country, currency: meta.currency, shipsTo: (meta.ships_to_countries || []).length, published: meta.published_products_count } : null,
      count: products.length, more: products.length === 250,
      min: prices[0] ?? null, max: prices.at(-1) ?? null, median: prices.length ? prices[prices.length >> 1] : null,
      oldest: created[0] || null, onSale: sale.length,
      avgDiscount: sale.length ? sale.reduce((a, p) => a + (1 - p.price / p.compare), 0) / sale.length : null,
      saleShare: all.length ? sale.length / all.length : null, charmShare: prices.length ? charm / prices.length : null,
      outOfStock: all.filter((p) => !p.inStock).length,
      new30: all.filter((p) => p.created && days(p.created) <= 30).length,
      updated7: all.filter((p) => p.updated && days(p.updated) <= 7).length,
      launches, months,
      bestSellers: handles.map((h) => byHandle.get(h)).filter(Boolean).slice(0, 8),
      newest: [...all].sort((a, b) => String(b.created).localeCompare(String(a.created))).slice(0, 5),
      stack,
    };
  }

  // ---------- rendering ----------
  const stat = (l, v) => `<div class="stat"><span>${l}</span><b>${v}</b></div>`;
  const kv = (k, v) => `<div class="kv"><span>${k}</span><span>${v}</span></div>`;
  const bars = (vals) => { const mx = Math.max(1, ...vals); return `<div class="bars">${vals.map((v) => `<i style="height:${Math.max(2, (v / mx) * 44)}px" title="${v}"></i>`).join("")}</div>`; };
  const item = (href, img, title, sub, rank) => `
    <a class="item" href="#" data-open="${esc(href)}">${rank != null ? `<span class="rank">${esc(rank)}</span>` : ""}
      ${img ? `<img class="thumb" src="${esc(thumb(img))}" alt="" loading="lazy" />` : `<span class="thumb"></span>`}
      <span class="item-body"><span class="item-title">${esc(title)}</span><span class="item-sub">${sub}</span></span></a>`;

  function header() {
    const s = data && data.shop;
    $("site-name").textContent = (s && s.name) || (live && live.meta && live.meta.name) || page.title || page.host;
    const bits = [page.host];
    if (page.isShopify === true || (s && s.is_shopify)) bits.push("Shopify");
    if (page.theme) bits.push(page.theme);
    $("site-meta").textContent = bits.join(" · ");
  }

  function tabsBar(found) {
    const t = found ? [["overview", "Overview"], ["ads", "Ads"], ["behaviour", "Behaviour"], ["live", "Live store"]] : [["live", "Live store"]];
    return `<div class="tabs">${t.map(([k, l]) => `<button data-tab="${k}" class="${tab === k ? "on" : ""}">${l}</button>`).join("")}</div>`;
  }

  function overview(shop) {
    const cur = shop.currency || "USD";
    const best = data.bestSellers || [];
    const roas = num(shop.est_ad_spend) > 0 && num(shop.est_monthly_revenue) ? (shop.est_monthly_revenue / shop.est_ad_spend).toFixed(1) + "×" : "–";
    return `
      <div class="stats">
        ${stat("Est. revenue/mo", money(shop.est_monthly_revenue, cur))}
        ${stat("Est. orders/mo", shop.est_monthly_orders ? "~" + compact(shop.est_monthly_orders) : "–")}
        ${stat("Visits/mo", shop.est_monthly_visits ? compact(shop.est_monthly_visits) : "–")}
        ${stat("Active ads", compact(shop.active_ads))}
        ${stat("Ad spend/mo", shop.est_ad_spend ? "~" + money(shop.est_ad_spend) : "–")}
        ${stat("Est. ROAS", roas)}
      </div>
      <p class="muted" style="margin:6px 0 0;font-size:11px">${shop.estimate_basis ? "Based on " + esc(basis(shop.estimate_basis)) : ""}${shop.store_since ? " · online since " + new Date(shop.store_since).getFullYear() : ""}${shop.reviews_30d ? " · +" + shop.reviews_30d + " reviews/30d" : ""}</p>
      <div class="actions">
        ${shop.tracked ? `<button class="btn" data-act="untrack">Stop tracking</button>` : `<button class="btn signal" data-act="track">Track store</button>`}
        <button class="btn" data-act="rescan">Rescan</button>
        <button class="btn" data-act="ads" title="Look this brand up in every ad library now">Scan all ad platforms</button>
      </div>
      <h3>Best sellers</h3>
      ${best.length ? `<div class="list">${best.slice(0, 6).map((p) => item("/products/" + p.id, p.image_url, p.title,
        money(p.price, cur) + (p.est_monthly_revenue ? " · ~" + money(p.est_monthly_revenue, cur) + "/mo" : "") + (p.activity_30d ? " · ⚡" + p.activity_30d : "") + (p.reviews_30d ? " · +" + p.reviews_30d + " reviews" : ""), p.best_seller_rank ?? "·")).join("")}</div>`
        : `<p class="muted">No products yet. Press Rescan.</p>`}`;
  }

  function adsTab(shop) {
    const a = data.ads || { total: 0, rows: [] };
    const s = data.adSummary || {};
    return `
      <div class="stats">
        ${stat("Active ads", compact(shop.active_ads))}
        ${stat("Total seen", compact(a.total))}
        ${stat("Ad spend/mo", shop.est_ad_spend ? "~" + money(shop.est_ad_spend) : "–")}
        ${stat("Impressions", s.impressions ? "~" + compact(s.impressions) : "–")}
        ${stat("New, 4 wks", compact(s.last28))}
        ${stat("Scaling now", compact(s.scaling))}
      </div>
      ${s.platforms && s.platforms.length ? `<p class="muted" style="margin:6px 0 0">${s.platforms.map((p) => esc((PLATFORM[p.k] || p.k) + " " + p.n)).join(" · ")}</p>` : ""}
      ${s.countries && s.countries.length ? `<p class="muted" style="margin:2px 0 0">Shown in: ${s.countries.map((c) => esc(c.k)).join(", ")}</p>` : ""}
      <h3>Latest ads</h3>
      ${a.rows.length ? `<div class="list">${a.rows.map((ad) => item("/ads?shop=" + shop.id, ad.image_url, ad.title || ad.body || "Ad",
        esc(platformName(ad)) + " · " + (ad.is_active ? "active" : "ended") + (ad.start_date ? " · " + days(ad.start_date) + "d" : "") +
        (ad.est_spend ? " · ~" + money(ad.est_spend) : "") + (ad.impressions_high || ad.views ? " · " + compact(ad.impressions_high || ad.views) + " views" : "") +
        (ad.variants_7d ? " · 📈+" + ad.variants_7d : ""))).join("")}</div>`
        : `<p class="muted">No ads found yet. Press “Scan all ad platforms” on the Overview tab.</p>`}`;
  }

  function behaviourTab() {
    const b = data.behaviour;
    if (!b) return `<p class="muted">Not enough data yet.</p>`;
    return `
      <ul class="insights">${b.insights.map((i) => `<li>${esc(i)}</li>`).join("") || "<li>Not enough data yet.</li>"}</ul>
      <h3>Launches per month</h3>${bars(b.launches)}
      <h3>Recent activity</h3>
      ${b.events.length ? b.events.map((e) => `<div class="ev"><span>${esc(e.title)}</span><span class="when">${ago(e.day)}</span></div>`).join("")
        : `<p class="muted">Events appear from the second daily scan.</p>`}
      <p style="margin-top:8px"><a href="#" data-open="/shops/${data.shop.id}?tab=behaviour">Full behaviour report ↗</a></p>`;
  }

  function liveTab(cur) {
    if (!live) return `<p class="muted">${page.isShopify === false ? "This doesn't look like a Shopify store." : "Reading the store…"}</p>`;
    const m = live.meta || {}, c = cur || m.currency || "USD", st = live.stack || {};
    return `
      <div class="stats">
        ${stat("Products", compact(m.published ?? live.count) + (live.more && !m.published ? "+" : ""))}
        ${stat("Median price", money(live.median, c))}
        ${stat("Catalog age", live.oldest ? ago(live.oldest).replace(" ago", "") : "–")}
        ${stat("New (30d)", live.new30)}
        ${stat("Changed (7d)", live.updated7)}
        ${stat("On sale", pct(live.saleShare))}
      </div>
      <p class="muted" style="margin:6px 0 0">${[m.city, m.country].filter(Boolean).map(esc).join(", ")}${m.shipsTo ? " · ships to " + m.shipsTo + " countries" : ""}${live.outOfStock ? " · " + live.outOfStock + " sold out" : ""}</p>
      <h3>Pricing</h3>
      ${kv("Range", money(live.min, c) + " – " + money(live.max, c))}
      ${kv("Avg discount on sale items", pct(live.avgDiscount))}
      ${kv("Charm prices (…99/…95)", pct(live.charmShare))}
      <h3>Launches per month (catalog dates)</h3>${bars(live.launches)}
      ${st.apps || st.tech ? `<h3>Stack</h3><div class="chips">${st.theme ? `<span class="chip"><b>Theme:</b> ${esc(st.theme)}</span>` : ""}${(st.apps || []).map((a) => `<span class="chip">${esc(a)}</span>`).join("")}${(st.tech || []).map((a) => `<span class="chip">${esc(a)}</span>`).join("")}</div>` : ""}
      ${live.bestSellers.length ? `<h3>Best sellers (store's ranking)</h3><div class="list">${live.bestSellers.map((p, i) => item("ext:" + page.origin + "/products/" + p.handle, p.image, p.title, money(p.price, c) + (p.compare && p.compare > p.price ? ` <s>${money(p.compare, c)}</s>` : "") + (p.inStock ? "" : " · sold out"), i + 1)).join("")}</div>` : ""}
      ${live.newest.length ? `<h3>Newest</h3><div class="list">${live.newest.map((p) => item("ext:" + page.origin + "/products/" + p.handle, p.image, p.title, money(p.price, c) + " · added " + ago(p.created))).join("")}</div>` : ""}`;
  }

  function render() {
    header();
    const c = $("content");
    const found = data && data.found;
    if (!found) {
      if (tab !== "live") tab = "live";
      setStatus("");
      c.innerHTML = `<div class="empty"><p><b>Not in your StoreScope yet.</b></p>
        <div class="actions"><button class="btn primary" data-act="save">Save store</button><button class="btn signal" data-act="track">Save &amp; track</button></div></div>
        ${tabsBar(false)}${liveTab()}`;
    } else {
      const shop = data.shop;
      setStatus(shop.check_error ? "Last scan failed: " + shop.check_error : shop.last_checked ? "Checked " + ago(shop.last_checked) : "Not scanned yet", !!shop.check_error);
      const body = tab === "ads" ? adsTab(shop) : tab === "behaviour" ? behaviourTab() : tab === "live" ? liveTab(shop.currency) : overview(shop);
      c.innerHTML = `<div class="row" style="justify-content:flex-end;margin-top:-4px"><a href="#" data-open="/shops/${shop.id}" class="muted">Open in StoreScope ↗</a></div>${tabsBar(true)}${body}`;
    }
    c.querySelectorAll("[data-tab]").forEach((b) => b.addEventListener("click", () => { tab = b.dataset.tab; render(); }));
    c.querySelectorAll("[data-act]").forEach((b) => b.addEventListener("click", () => act(b.dataset.act, b)));
    c.querySelectorAll("[data-open]").forEach((a) => a.addEventListener("click", (e) => {
      e.preventDefault();
      const t = a.dataset.open;
      ask("open", { url: t.startsWith("ext:") ? t.slice(4) : location.origin + t });
    }));
    c.querySelectorAll("img.thumb").forEach((img) => img.addEventListener("error", () => (img.style.visibility = "hidden")));
    $("foot").textContent = `Panel ${PANEL_VERSION} · extension ${shellVersion}`;
  }

  async function act(action, btn) {
    const label = btn.textContent;
    btn.disabled = true;
    btn.textContent = action === "ads" ? "Searching ad libraries… (up to a minute)" : action === "save" || action === "rescan" ? "Scanning store…" : "Saving…";
    try { data = await api("POST", { action }); render(); }
    catch (e) { setStatus(e.message, true); btn.disabled = false; btn.textContent = label; }
  }

  async function start() {
    if (!page) { $("site-name").textContent = "Open a store's website"; $("site-meta").textContent = ""; setStatus("StoreScope works on regular web pages, like a Shopify store's homepage."); return; }
    header();
    const livePromise = page.isShopify === false ? Promise.resolve(null) : liveScan();
    setStatus("Looking up this store…");
    try { data = await api("GET"); render(); } catch (e) { setStatus(e.message || "Could not reach StoreScope.", true); }
    live = await livePromise;
    if (live) render();
  }
})();
