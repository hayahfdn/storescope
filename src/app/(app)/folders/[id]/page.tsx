import Link from "next/link";
import { notFound } from "next/navigation";
import { AdCard } from "@/components/AdCard";
import { ProductCard } from "@/components/ProductCard";
import { Empty, PageHeader, ShopBadge } from "@/components/ui";
import { deleteFolderAction, removeFromFolderAction } from "@/lib/actions";
import { getFolder, listFolders } from "@/lib/queries";

function Remove({ folderId, type, id }: { folderId: number; type: string; id: string | number }) {
  return (
    <form action={removeFromFolderAction}>
      <input type="hidden" name="folderId" value={folderId} /><input type="hidden" name="type" value={type} /><input type="hidden" name="id" value={String(id)} />
      <button className="text-xs text-muted hover:text-signal">Remove</button>
    </form>
  );
}

export default async function FolderPage({ params }: PageProps<"/folders/[id]">) {
  const id = Number((await params).id);
  const [data, folders] = await Promise.all([getFolder(id), listFolders()]);
  if (!data) notFound();
  const { folder, shops, products, ads } = data;
  const empty = !shops.length && !products.length && !ads.length;
  return (
    <>
      <PageHeader title={folder.name} subtitle={`${shops.length} shops · ${products.length} products · ${ads.length} ads`}
        actions={<form action={deleteFolderAction}><input type="hidden" name="folderId" value={id} /><button className="btn-ghost text-signal">Delete folder</button></form>} />
      {empty && <Empty title="This folder is empty" />}
      {shops.length > 0 && (
        <section className="mb-8"><h2 className="mb-3 font-display text-lg font-bold">Shops</h2>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {shops.map((s) => (
              <div key={s.id} className="card flex items-center gap-3 p-3">
                <ShopBadge domain={s.domain} size={32} />
                <Link href={`/shops/${s.id}`} className="flex-1 truncate font-semibold hover:underline">{s.name ?? s.domain}</Link>
                <Remove folderId={id} type="shop" id={s.id} />
              </div>
            ))}
          </div>
        </section>
      )}
      {products.length > 0 && (
        <section className="mb-8"><h2 className="mb-3 font-display text-lg font-bold">Products</h2>
          <div className="grid grid-cols-2 gap-4 md:grid-cols-4">{products.map((p) => <div key={p.id}><ProductCard p={p} folders={folders} /><Remove folderId={id} type="product" id={p.id} /></div>)}</div>
        </section>
      )}
      {ads.length > 0 && (
        <section><h2 className="mb-3 font-display text-lg font-bold">Ads</h2>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">{ads.map((a) => <div key={a.id}><AdCard ad={a} folders={folders} /><Remove folderId={id} type="ad" id={a.id} /></div>)}</div>
        </section>
      )}
    </>
  );
}
