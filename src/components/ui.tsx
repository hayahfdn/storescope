import Link from "next/link";
import type { ReactNode } from "react";
import { withParams, type SP } from "@/lib/format";
import { PAGE_SIZE } from "@/lib/queries";

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="font-display text-[28px] font-bold leading-tight tracking-tight">{title}</h1>
        {subtitle && <p className="mt-0.5 text-muted">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Stat({ label, value, hint, tone }: { label: string; value: ReactNode; hint?: ReactNode; tone?: "signal" | "mint" }) {
  return (
    <div className="card px-4 py-3">
      <div className="text-[11px] font-semibold uppercase tracking-wider text-muted">{label}</div>
      <div className={`mt-1 font-display text-2xl font-bold ${tone === "signal" ? "text-signal" : tone === "mint" ? "text-mint" : ""}`}>{value}</div>
      {hint && <div className="mt-0.5 text-xs text-muted">{hint}</div>}
    </div>
  );
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="card flex flex-col items-center px-6 py-14 text-center">
      <div className="mb-2 text-3xl text-line">◎</div>
      <div className="font-display text-lg font-semibold">{title}</div>
      {children && <div className="mt-1 max-w-md text-muted">{children}</div>}
    </div>
  );
}

export function Pagination({ base, params, page, total }: { base: string; params: SP; page: number; total: number }) {
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  if (pages <= 1) return null;
  return (
    <div className="mt-6 flex items-center justify-center gap-2 text-sm">
      {page > 1 && <Link className="btn-ghost" href={withParams(base, params, { page: page - 1 })}>← Prev</Link>}
      <span className="px-2 text-muted">Page {page} of {pages}</span>
      {page < pages && <Link className="btn-ghost" href={withParams(base, params, { page: page + 1 })}>Next →</Link>}
    </div>
  );
}

export function FilterBar({ children, reset }: { children: ReactNode; reset: string }) {
  return (
    <form className="card mb-5 grid grid-cols-2 items-end gap-3 p-3 sm:grid-cols-3 lg:grid-cols-6 xl:grid-cols-8">
      {children}
      <div className="col-span-2 flex gap-2 sm:col-span-1">
        <button className="btn-primary flex-1">Apply</button>
        <Link href={reset} className="btn-ghost">Reset</Link>
      </div>
    </form>
  );
}

export function Field({ label, children, wide }: { label: string; children: ReactNode; wide?: boolean }) {
  return (
    <label className={wide ? "col-span-2" : ""}>
      <span className="label">{label}</span>
      {children}
    </label>
  );
}

export function Select({ name, value, options, any = "Any" }: { name: string; value?: string; options: (string | [string, string])[]; any?: string | null }) {
  return (
    <select name={name} defaultValue={value ?? ""} className="input">
      {any !== null && <option value="">{any}</option>}
      {options.map((o) => {
        const [v, l] = Array.isArray(o) ? o : [o, o];
        return <option key={v} value={v}>{l}</option>;
      })}
    </select>
  );
}

export function Thumb({ src, alt, className = "" }: { src?: string | null; alt: string; className?: string }) {
  if (!src) return <div className={`flex items-center justify-center bg-paper text-xs text-muted ${className}`}>No image</div>;
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src} alt={alt} loading="lazy" referrerPolicy="no-referrer" className={`object-cover ${className}`} />;
}

export function ShopBadge({ domain, logo, size = 28 }: { domain: string; logo?: string | null; size?: number }) {
  const fav = `https://www.google.com/s2/favicons?domain=${domain}&sz=64`;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={logo && logo.includes("favicon") ? logo : fav} alt="" width={size} height={size}
      className="shrink-0 rounded-md border border-line bg-white object-contain p-0.5" style={{ width: size, height: size }} />
  );
}

export function Sparkline({ values, width = 120, height = 32, invert = false, color = "#ff5a36" }: { values: (number | null)[]; width?: number; height?: number; invert?: boolean; color?: string }) {
  const pts = values.map((v, i) => [i, v] as const).filter(([, v]) => v != null) as [number, number][];
  if (pts.length < 2) return <span className="text-xs text-muted">Not enough history yet</span>;
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const sx = (x: number) => ((x - x0) / Math.max(1, x1 - x0)) * (width - 4) + 2;
  const sy = (y: number) => {
    const t = (y - y0) / Math.max(1e-9, y1 - y0);
    return 2 + (invert ? t : 1 - t) * (height - 4);
  };
  const d = pts.map(([x, y], i) => `${i ? "L" : "M"}${sx(x).toFixed(1)},${sy(y).toFixed(1)}`).join(" ");
  return (
    <svg width={width} height={height} className="overflow-visible">
      <path d={d} fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}

export function GrowthPill({ score }: { score: number | null | undefined }) {
  if (score == null) return <span className="chip bg-paper text-muted">–</span>;
  const s = Math.round(Number(score));
  const cls = s >= 65 ? "bg-mint-soft text-mint" : s >= 45 ? "bg-amber-soft text-amber" : "bg-signal-soft text-signal";
  return <span className={`chip ${cls}`}>{s >= 65 ? "▲" : s >= 45 ? "■" : "▼"} {s}</span>;
}

export function Tabs({ tabs, active, base, params }: { tabs: [string, string][]; active: string; base: string; params: SP }) {
  return (
    <div className="mb-5 flex gap-1 overflow-x-auto border-b border-line">
      {tabs.map(([k, label]) => (
        <Link key={k} href={withParams(base, params, { tab: k === tabs[0][0] ? undefined : k })}
          className={`-mb-px whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium ${active === k ? "border-signal text-ink" : "border-transparent text-muted hover:text-ink"}`}>
          {label}
        </Link>
      ))}
    </div>
  );
}
