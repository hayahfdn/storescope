import Link from "next/link";
import { Logo } from "@/components/Logo";
import { Nav } from "@/components/Nav";

export default function AppLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="flex min-h-screen">
      <aside className="sticky top-0 hidden h-screen w-56 shrink-0 flex-col bg-ink px-3 py-5 text-white md:flex">
        <Link href="/" className="mb-7 px-2"><Logo /></Link>
        <Nav />
        <div className="mt-auto px-3 text-[11px] leading-relaxed text-white/35">
          Data refreshes daily. Revenue and traffic are estimates.
        </div>
      </aside>
      <div className="min-w-0 flex-1">
        <header className="flex items-center justify-between border-b border-line bg-ink px-4 py-3 text-white md:hidden">
          <Logo />
          <details className="relative">
            <summary className="list-none text-sm text-white/70">Menu</summary>
            <div className="absolute right-0 z-30 mt-2 w-56 rounded-xl bg-ink p-3 shadow-xl"><Nav /></div>
          </details>
        </header>
        <main className="mx-auto max-w-[1400px] px-5 py-6 md:px-8">{children}</main>
      </div>
    </div>
  );
}
