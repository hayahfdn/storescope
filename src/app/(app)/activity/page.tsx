import Link from "next/link";
import { EVENT, EventRow } from "@/components/Behaviour";
import { Empty, Field, FilterBar, PageHeader, Select, ShopBadge } from "@/components/ui";
import { activityFeed } from "@/lib/behaviour";
import { fmtNum, sp, spNum, type SP } from "@/lib/format";

export const metadata = { title: "Activity" };

export default async function ActivityPage({ searchParams }: PageProps<"/activity">) {
  const params = (await searchParams) as SP;
  const days = spNum(params, "days") ?? 7;
  const { rows, summary, movers } = await activityFeed({ kind: sp(params, "kind"), tracked: sp(params, "tracked") === "1", days });
  return (
    <>
      <PageHeader title="Activity" subtitle={`What stores did in the last ${days} days: launches, price moves, sales, sell-outs, new apps and markets, ad bursts.`} />
      <FilterBar reset="/activity">
        <Field label="Event"><Select name="kind" value={sp(params, "kind")} any="All events" options={Object.entries(EVENT).map(([k, [l]]) => [k, l])} /></Field>
        <Field label="Period"><Select name="days" value={sp(params, "days")} any={null} options={[["1", "Today"], ["7", "Last 7 days"], ["30", "Last 30 days"], ["90", "Last 90 days"]]} /></Field>
        <Field label="Stores"><Select name="tracked" value={sp(params, "tracked")} any="All stores" options={[["1", "Tracked brands"]]} /></Field>
      </FilterBar>

      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <div className="card p-4">
          {rows.length ? <ul className="divide-y divide-line">{rows.map((e) => <EventRow key={e.id} e={e} showShop />)}</ul>
            : <Empty title="No activity yet">Events are recorded from each store&apos;s second daily scan onward.</Empty>}
        </div>
        <aside className="space-y-4">
          <div className="card p-4">
            <h3 className="mb-2 font-display font-semibold">Digest</h3>
            {summary.length ? (
              <ul className="space-y-1.5 text-sm">
                {summary.map((s) => {
                  const [label, icon, cls] = EVENT[s.kind] ?? [s.kind, "•", "bg-paper"];
                  return (
                    <li key={s.kind} className="flex items-center gap-2">
                      <Link href={`/activity?days=${days}&kind=${s.kind}`} className={`chip ${cls}`}>{icon} {label}</Link>
                      <span className="ml-auto font-semibold">{fmtNum(s.n)}</span>
                      <span className="w-20 text-right text-xs text-muted">{s.shops} store{s.shops > 1 ? "s" : ""}</span>
                    </li>
                  );
                })}
              </ul>
            ) : <p className="text-sm text-muted">Nothing yet.</p>}
          </div>
          <div className="card p-4">
            <h3 className="mb-2 font-display font-semibold">Most active stores</h3>
            {movers.length ? (
              <ul className="space-y-2 text-sm">
                {movers.map((m) => (
                  <li key={m.id}>
                    <Link href={`/shops/${m.id}?tab=behaviour`} className="flex items-center gap-2 hover:underline">
                      <ShopBadge domain={m.domain} size={24} />
                      <span className="min-w-0 flex-1 truncate font-medium">{m.name ?? m.domain}</span>
                      <span className="text-muted">{m.n} events</span>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : <p className="text-sm text-muted">Nothing yet.</p>}
          </div>
        </aside>
      </div>
    </>
  );
}
