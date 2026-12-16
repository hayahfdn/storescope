// StoreScope extension shell (v0.3).
// The panel UI is loaded live from your StoreScope app (<app>/ext/panel.html), so new features appear
// as soon as the app is updated, without reinstalling. This shell only:
//  - keeps your app address and API key (chrome.storage),
//  - reads basic store info from the open tab (window.Shopify),
//  - fetches the store's own public pages on the panel's request (same origin as the store, read-only),
//  - opens links in new tabs.
const VERSION = chrome.runtime.getManifest().version;
const DEFAULT_APP = "https://storescope-blond.vercel.app";
const $ = (id) => document.getElementById(id);
let cfg = { appUrl: DEFAULT_APP, apiKey: "" };
let tabId = null, pageInfo = null;

function detectInPage() {
  const S = window.Shopify;
  const meta = (n) => document.querySelector(`meta[property="${n}"],meta[name="${n}"]`)?.content || null;
  return {
    host: location.hostname, origin: location.origin, url: location.href,
    title: meta("og:site_name") || document.title,
    isShopify: !!(S && (S.shop || S.theme)) || !!document.querySelector('link[href*="cdn.shopify.com"],script[src*="cdn.shopify.com"]'),
    myshopify: S?.shop || null, theme: S?.theme?.schema_name || S?.theme?.name || null, themeId: S?.theme?.id || null,
    currency: S?.currency?.active || null, country: S?.country || null, locale: S?.locale || null,
  };
}

// Fetches same-origin paths inside the store's page and returns their text (capped). Paths only, no code.
async function fetchInPage(paths) {
  const cap = 2_000_000;
  return Promise.all(paths.map(async (p) => {
    try {
      if (typeof p !== "string" || !p.startsWith("/") || p.startsWith("//")) return null;
      const r = await fetch(p, { credentials: "omit" });
      if (!r.ok) return null;
      return (await r.text()).slice(0, cap);
    } catch { return null; }
  }));
}

async function loadSettings() {
  const s = await chrome.storage.local.get(["appUrl", "apiKey"]);
  cfg = { appUrl: (s.appUrl || DEFAULT_APP).replace(/\/+$/, ""), apiKey: s.apiKey || "" };
  $("app-url").value = cfg.appUrl;
  $("api-key").value = cfg.apiKey;
}
function showSettings(show) {
  $("settings").hidden = !show;
  $("panel").hidden = show;
  $("offline").hidden = true;
}
$("gear").addEventListener("click", () => showSettings($("settings").hidden));
$("save-settings").addEventListener("click", async () => {
  const appUrl = $("app-url").value.trim().replace(/\/+$/, "") || DEFAULT_APP;
  const apiKey = $("api-key").value.trim();
  await chrome.storage.local.set({ appUrl, apiKey });
  cfg = { appUrl, apiKey };
  $("settings-msg").textContent = "Saved";
  showSettings(false);
  loadPanel();
});

async function detectTab() {
  // ?tab=<id> lets the popup be opened as a page for testing; normally it's the active tab.
  const forced = Number(new URLSearchParams(location.search).get("tab"));
  const [tab] = forced ? [await chrome.tabs.get(forced)] : await chrome.tabs.query({ active: true, currentWindow: true });
  tabId = tab?.id ?? null;
  if (!tab?.url || !/^https?:/.test(tab.url)) return null;
  try {
    const [res] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, world: "MAIN", func: detectInPage });
    return res?.result || null;
  } catch {
    const u = new URL(tab.url);
    return { host: u.hostname, origin: u.origin, url: tab.url, title: tab.title, isShopify: null };
  }
}

function loadPanel() {
  const frame = $("panel");
  const appOrigin = new URL(cfg.appUrl).origin;
  const timer = setTimeout(() => { $("offline").hidden = false; }, 12000);
  window.onmessage = async (e) => {
    if (e.origin !== appOrigin || e.source !== frame.contentWindow || e.data?.source !== "storescope-panel") return;
    const m = e.data;
    const reply = (result) => frame.contentWindow.postMessage({ source: "storescope-shell", type: "reply", id: m.id, result }, appOrigin);
    if (m.type === "ready") {
      clearTimeout(timer);
      frame.contentWindow.postMessage({ source: "storescope-shell", type: "init", key: cfg.apiKey, page: pageInfo, version: VERSION }, appOrigin);
    } else if (m.type === "fetch") {
      if (!tabId || !pageInfo) return reply(null);
      try {
        const [res] = await chrome.scripting.executeScript({ target: { tabId }, world: "ISOLATED", func: fetchInPage, args: [(m.paths || []).slice(0, 10)] });
        reply(res?.result ?? null);
      } catch { reply(null); }
    } else if (m.type === "open") {
      if (/^https?:\/\//.test(m.url || "")) chrome.tabs.create({ url: m.url });
      reply(true);
    } else if (m.type === "settings") {
      showSettings(true);
      reply(true);
    }
  };
  frame.src = `${cfg.appUrl}/ext/panel.html?v=${encodeURIComponent(VERSION)}&t=${Date.now()}`;
  frame.hidden = false;
}

(async function init() {
  await loadSettings();
  pageInfo = await detectTab();
  if (!cfg.apiKey) { showSettings(true); return; }
  loadPanel();
})();
