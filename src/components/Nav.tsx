"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense } from "react";

const groups: { title: string; items: [string, string, string][] }[] = [
  { title: "Discover", items: [["/", "Overview", "◎"], ["/shops", "Shops", "▦"], ["/products", "Products", "◇"], ["/ads", "Ad library", "▶"], ["/advertisers", "Advertisers", "◉"], ["/landing-pages", "Landing pages", "↗"]] },
  { title: "Workspace", items: [["/tracker", "Brand tracker", "◷"], ["/activity", "Activity", "≋"], ["/folders", "Folders", "▤"], ["/tools", "Tools", "⌘"], ["/settings", "Data & settings", "⚙"]] },
];

export function Nav() {
  return <Suspense fallback={<NavLinks path="" />}><LiveNav /></Suspense>;
}

function LiveNav() {
  return <NavLinks path={usePathname()} />;
}

function NavLinks({ path }: { path: string }) {
  return (
    <nav className="flex flex-col gap-5">
      {groups.map((g) => (
        <div key={g.title}>
          <div className="mb-1.5 px-3 text-[10px] font-semibold uppercase tracking-[0.14em] text-white/35">{g.title}</div>
          {g.items.map(([href, label, icon]) => {
            const active = href === "/" ? path === "/" : path.startsWith(href);
            return (
              <Link key={href} href={href}
                className={`flex items-center gap-2.5 rounded-lg px-3 py-1.5 text-[13.5px] transition-colors ${active ? "bg-white/10 text-white" : "text-white/60 hover:bg-white/5 hover:text-white"}`}>
                <span className={`w-4 text-center text-[12px] ${active ? "text-signal" : ""}`}>{icon}</span>
                {label}
              </Link>
            );
          })}
        </div>
      ))}
    </nav>
  );
}
