import { ProductCard } from "@/components/ProductCard";
import { Empty, Field, FilterBar, PageHeader, Pagination, Select } from "@/components/ui";
import { fmtNum, sp, spNum, type SP } from "@/lib/format";
import { facets, listFolders, listProducts } from "@/lib/queries";

export const metadata = { title: "Products" };

export default async function ProductsPage({ searchParams }: PageProps<"/products">) {
  const params = (await searchParams) as SP;
  const [{ rows, total, page }, f, folders] = await Promise.all([
    listProducts({
      q: sp(params, "q"), niche: sp(params, "niche"), currency: sp(params, "currency"),
      minPrice: spNum(params, "minPrice"), maxPrice: spNum(params, "maxPrice"), days: spNum(params, "days"),
      hasAds: sp(params, "ads") === "1", shop: spNum(params, "shop"), sort: sp(params, "sort"), page: spNum(params, "page"),
    }),
    facets(), listFolders(),
  ]);
  return (
    <>
      <PageHeader title="Winning products" subtitle={`${fmtNum(total)} products across tracked stores, ranked by estimated sales`} />
      <FilterBar reset="/products">
        <Field label="Search" wide><input name="q" defaultValue={sp(params, "q")} placeholder="Product, type or tag" className="input" /></Field>
        <Field label="Niche"><Select name="niche" value={sp(params, "niche")} options={f.niches.map((n) => n.v)} /></Field>
        <Field label="Currency"><Select name="currency" value={sp(params, "currency")} options={f.currencies.map((n) => n.v)} /></Field>
        <Field label="Price min"><input name="minPrice" type="number" min={0} defaultValue={sp(params, "minPrice")} className="input" /></Field>
        <Field label="Price max"><input name="maxPrice" type="number" min={0} defaultValue={sp(params, "maxPrice")} className="input" /></Field>
        <Field label="Launched"><Select name="days" value={sp(params, "days")} any="Any time" options={[["7", "Last 7 days"], ["30", "Last 30 days"], ["90", "Last 90 days"]]} /></Field>
        <Field label="Advertised"><Select name="ads" value={sp(params, "ads")} options={[["1", "Has ads"]]} /></Field>
        <Field label="Sort by"><Select name="sort" value={sp(params, "sort")} any={null} options={[["revenue", "Est. revenue"], ["activity", "Selling now (stock moves)"], ["reviews", "New reviews"], ["newest", "Newest"], ["ads", "Most ads"], ["discount", "Biggest discount"], ["price_low", "Price ↑"], ["price_high", "Price ↓"]]} /></Field>
      </FilterBar>
      {rows.length ? <div className="grid grid-cols-2 gap-4 md:grid-cols-4 xl:grid-cols-6">{rows.map((p) => <ProductCard key={p.id} p={p} folders={folders} />)}</div>
        : <Empty title="No products match" />}
      <Pagination base="/products" params={params} page={page} total={total} />
    </>
  );
}
