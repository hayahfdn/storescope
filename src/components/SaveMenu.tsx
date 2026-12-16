import { saveToFolderAction } from "@/lib/actions";
import type { Row } from "@/lib/queries";

/** "Save to folder" popover; works without client JS (native <details>). */
export function SaveMenu({ type, id, folders, compact }: { type: "shop" | "product" | "ad"; id: string | number; folders: Row[]; compact?: boolean }) {
  return (
    <details className="relative">
      <summary className={`list-none ${compact ? "btn-ghost !px-2 !py-1 text-xs" : "btn-ghost"}`}>☆ Save</summary>
      <form action={saveToFolderAction} className="card absolute right-0 z-20 mt-1 w-56 space-y-2 p-3 shadow-lg">
        <input type="hidden" name="type" value={type} />
        <input type="hidden" name="id" value={String(id)} />
        {folders.length > 0 && (
          <select name="folderId" className="input" defaultValue={String(folders[0].id)}>
            {folders.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
          </select>
        )}
        <input name="newFolder" placeholder={folders.length ? "…or new folder name" : "New folder name"} className="input" />
        <button className="btn-primary w-full">Save</button>
      </form>
    </details>
  );
}
