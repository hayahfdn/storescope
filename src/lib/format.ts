export const fmtNum = (n: unknown) =>
  n == null || n === "" ? "–" : new Intl.NumberFormat("en", { notation: Number(n) >= 10000 ? "compact" : "standard", maximumFractionDigits: 1 }).format(Number(n));

export const fmtMoney = (n: unknown, currency = "USD") => {
  if (n == null || n === "") return "–";
  const v = Number(n);
  try {
    return new Intl.NumberFormat("en", { style: "currency", currency: currency || "USD", notation: v >= 10000 ? "compact" : "standard", maximumFractionDigits: v >= 100 ? 0 : 2 }).format(v);
  } catch {
    return `${v.toFixed(2)} ${currency}`;
  }
};

export const daysSince = (d: unknown) => {
  if (!d) return null;
  const t = new Date(d as string).getTime();
  return Number.isNaN(t) ? null : Math.max(0, Math.floor((Date.now() - t) / 864e5));
};

export const fmtDate = (d: unknown) =>
  d ? new Date(d as string).toLocaleDateString("en", { month: "short", day: "numeric", year: "numeric" }) : "–";

export const ago = (d: unknown) => {
  const n = daysSince(d);
  if (n == null) return "–";
  if (n === 0) return "today";
  if (n === 1) return "yesterday";
  if (n < 60) return `${n}d ago`;
  return `${Math.round(n / 30)}mo ago`;
};

/** Rough traffic tier from Tranco rank (lower rank = more visits). */
export function trafficTier(rank: number | null | undefined): { label: string; visits: string } {
  if (!rank) return { label: "Small", visits: "<10K/mo" };
  const v = 1.2e9 / rank;
  const label = rank < 20000 ? "Very high" : rank < 100000 ? "High" : rank < 400000 ? "Medium" : "Low";
  return { label, visits: `~${fmtNum(Math.round(v))}/mo` };
}

export type SP = Record<string, string | string[] | undefined>;
export const sp = (s: SP, k: string) => {
  const v = s[k];
  return (Array.isArray(v) ? v[0] : v)?.trim() || undefined;
};
export const spNum = (s: SP, k: string) => {
  const v = sp(s, k);
  return v != null && v !== "" && !Number.isNaN(Number(v)) ? Number(v) : undefined;
};

export function withParams(base: string, s: SP, patch: Record<string, string | number | undefined>) {
  const u = new URLSearchParams();
  for (const [k, v] of Object.entries(s)) if (v != null && !Array.isArray(v) && v !== "") u.set(k, v);
  for (const [k, v] of Object.entries(patch)) if (v == null || v === "") u.delete(k); else u.set(k, String(v));
  const q = u.toString();
  return q ? `${base}?${q}` : base;
}
