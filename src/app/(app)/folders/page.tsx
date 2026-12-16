import Link from "next/link";
import { Empty, PageHeader } from "@/components/ui";
import { createFolderAction } from "@/lib/actions";
import { ago } from "@/lib/format";
import { listFolders } from "@/lib/queries";

export const metadata = { title: "Folders" };

export default async function FoldersPage() {
  const folders = await listFolders();
  return (
    <>
      <PageHeader title="Folders" subtitle="Collections of shops, products and ads you've saved."
        actions={<form action={createFolderAction} className="flex gap-2"><input name="name" required placeholder="New folder" className="input w-48" /><button className="btn-primary">Create</button></form>} />
      {folders.length === 0 ? <Empty title="No folders yet">Use ☆ Save on any shop, product or ad.</Empty> : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {folders.map((f) => (
            <Link key={f.id} href={`/folders/${f.id}`} className="card p-4 hover:border-ink">
              <div className="text-2xl text-signal">▤</div>
              <div className="mt-1 font-display text-lg font-semibold">{f.name}</div>
              <div className="text-xs text-muted">{f.items} items · created {ago(f.created_at)}</div>
            </Link>
          ))}
        </div>
      )}
    </>
  );
}
