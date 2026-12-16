import { AdCard } from "@/components/AdCard";
import { Empty, Field, FilterBar, PageHeader, Pagination, Select } from "@/components/ui";
import { fmtNum, sp, spNum, type SP } from "@/lib/format";
import { facets, listAds, listFolders } from "@/lib/queries";

export const metadata = { title: "Ad library" };

export default async function AdsPage({ searchParams }: PageProps<"/ads">) {
  const params = (await searchParams) as SP;
  const [{ rows, total, page }, f, folders] = await Promise.all([
    listAds({
      q: sp(params, "q"), platform: sp(params, "platform"), media: sp(params, "media"), status: sp(params, "status"),
      minDays: spNum(params, "minDays"), started: spNum(params, "started"), country: sp(params, "country"),
      cta: sp(params, "cta"), shop: spNum(params, "shop"), advertiser: sp(params, "advertiser"), niche: sp(params, "niche"),
      sort: sp(params, "sort"), page: spNum(params, "page"),
    }),
    facets(), listFolders(),
  ]);
  return (
    <>
      <PageHeader title="Ad library" subtitle={`${fmtNum(total)} ads from Meta, TikTok and Google`} />
      <FilterBar reset="/ads">
        <Field label="Search" wide><input name="q" defaultValue={sp(params, "q")} placeholder="Ad text, brand or domain" className="input" /></Field>
        <Field label="Platform"><Select name="platform" value={sp(params, "platform")} options={[["meta", "Meta"], ["tiktok", "TikTok"], ["google", "Google & YouTube"], ["snap", "Snapchat"], ["linkedin", "LinkedIn"], ["pinterest", "Pinterest"]]} /></Field>
        <Field label="Status"><Select name="status" value={sp(params, "status")} options={[["active", "Active"], ["inactive", "Stopped"]]} /></Field>
        <Field label="Format"><Select name="media" value={sp(params, "media")} options={[["video", "Video"], ["image", "Image"], ["carousel", "Carousel"]]} /></Field>
        <Field label="Running at least"><Select name="minDays" value={sp(params, "minDays")} options={[["7", "7 days"], ["14", "14 days"], ["30", "30 days"], ["60", "60 days"], ["90", "90 days"]]} /></Field>
        <Field label="Started within"><Select name="started" value={sp(params, "started")} any="Any time" options={[["1", "24 hours"], ["7", "7 days"], ["30", "30 days"]]} /></Field>
        <Field label="Niche"><Select name="niche" value={sp(params, "niche")} options={f.niches.map((n) => n.v)} /></Field>
        <Field label="Country"><input name="country" defaultValue={sp(params, "country")} placeholder="US, FR…" className="input" /></Field>
        <Field label="Call to action"><input name="cta" defaultValue={sp(params, "cta")} placeholder="Shop now" className="input" /></Field>
        <Field label="Sort by"><Select name="sort" value={sp(params, "sort")} any={null} options={[["variants", "Most copies"], ["scaling", "Scaling this week"], ["spend", "Est. spend"], ["longest", "Longest running"], ["newest", "Newest"], ["reach", "EU reach"], ["views", "Views"]]} /></Field>
        {sp(params, "shop") && <input type="hidden" name="shop" value={sp(params, "shop")} />}
        {sp(params, "advertiser") && <input type="hidden" name="advertiser" value={sp(params, "advertiser")} />}
      </FilterBar>
      {rows.length ? <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">{rows.map((a) => <AdCard key={a.id} ad={a} folders={folders} />)}</div>
        : <Empty title="No ads match">Ads arrive with the daily job. Add keywords in Data &amp; settings to collect more.</Empty>}
      <Pagination base="/ads" params={params} page={page} total={total} />
    </>
  );
}
