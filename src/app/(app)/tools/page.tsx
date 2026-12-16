import { Calculators, HookGenerator } from "@/components/Calculators";
import { PageHeader } from "@/components/ui";
import { addShopAction } from "@/lib/actions";

export const metadata = { title: "Tools" };

export default function ToolsPage() {
  return (
    <>
      <PageHeader title="Tools" subtitle="Store inspector, exporters and profit calculators." />
      <div className="mb-4 grid gap-4 lg:grid-cols-2">
        <div className="card p-4">
          <h3 className="font-display text-lg font-semibold">Store inspector</h3>
          <p className="mb-3 text-xs text-muted">Detect theme, apps, pixels, best sellers, traffic tier and ads for any Shopify store. It is saved to your database.</p>
          <form action={addShopAction} className="flex gap-2">
            <input name="domains" required placeholder="store.com" className="input" />
            <button className="btn-signal">Inspect</button>
          </form>
        </div>
        <div className="card p-4">
          <h3 className="font-display text-lg font-semibold">Product exporter</h3>
          <p className="mb-3 text-xs text-muted">Download a Shopify store&apos;s full public catalog as a CSV that opens in Excel or Google Sheets.</p>
          <form action="/api/export/products" method="get" className="flex gap-2">
            <input name="domain" required placeholder="store.com" className="input" />
            <button className="btn-primary">Download CSV</button>
          </form>
        </div>
      </div>
      <div className="mb-4"><HookGenerator /></div>
      <Calculators />
    </>
  );
}
