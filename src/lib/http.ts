const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";

export async function getText(url: string, timeoutMs = 15000): Promise<{ status: number; text: string; finalUrl: string }> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      headers: { "user-agent": UA, accept: "text/html,application/json;q=0.9,*/*;q=0.8" },
      redirect: "follow",
      signal: ctrl.signal,
    });
    return { status: res.status, text: await res.text(), finalUrl: res.url };
  } finally {
    clearTimeout(t);
  }
}

export async function getJson<T = unknown>(url: string, timeoutMs = 15000): Promise<T | null> {
  const r = await getText(url, timeoutMs);
  if (r.status !== 200) return null;
  try {
    return JSON.parse(r.text) as T;
  } catch {
    return null;
  }
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Normalise any URL or host to a bare domain like "example.com". */
export function toDomain(input: string | null | undefined): string | null {
  if (!input) return null;
  let s = input.trim().toLowerCase();
  if (!s) return null;
  if (!/^https?:\/\//.test(s)) s = "https://" + s;
  try {
    const host = new URL(s).hostname.replace(/^www\./, "");
    return host.includes(".") ? host : null;
  } catch {
    return null;
  }
}

/** Domains that appear as ad destinations but are never stores. */
const NOT_STORES = [
  "facebook.com", "fb.com", "fb.me", "instagram.com", "messenger.com", "whatsapp.com", "wa.me",
  "google.com", "youtube.com", "youtu.be", "tiktok.com", "apple.com", "apps.apple.com",
  "play.google.com", "amazon.com", "linktr.ee", "bit.ly", "forms.gle", "calendly.com",
  "pinterest.com", "twitter.com", "x.com", "linkedin.com", "etsy.com", "ebay.com",
];
export function isLikelyStoreDomain(domain: string): boolean {
  return !NOT_STORES.some((d) => domain === d || domain.endsWith("." + d));
}
