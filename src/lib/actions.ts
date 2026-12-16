"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { sql } from "./db";
import { scanShop, upsertShop } from "./collect/shopify";
import { collectMetaForShop, refreshAdRollups, collectAllForShop } from "./collect/ads";
import { computeEstimates } from "./collect/enrich";
import { sessionToken } from "./auth";

const s = (f: FormData, k: string) => String(f.get(k) ?? "").trim();

export async function addShopAction(form: FormData) {
  const domains = s(form, "domains").split(/[\s,]+/).filter(Boolean).slice(0, 50);
  let lastId: number | null = null;
  for (const d of domains) {
    const id = await upsertShop(d, "manual");
    if (id) {
      lastId = id;
      if (domains.length <= 3) await scanShop(id);
      if (form.get("track")) await sql`insert into tracked_shops (shop_id) values (${id}) on conflict do nothing`;
    }
  }
  if (domains.length <= 3) await computeEstimates();
  revalidatePath("/", "layout");
  if (lastId && domains.length === 1) redirect(`/shops/${lastId}`);
}

export async function toggleTrackAction(form: FormData) {
  const id = Number(s(form, "shopId"));
  const [t] = await sql`select 1 from tracked_shops where shop_id = ${id}`;
  if (t) await sql`delete from tracked_shops where shop_id = ${id}`;
  else await sql`insert into tracked_shops (shop_id) values (${id})`;
  revalidatePath("/", "layout");
}

export async function rescanShopAction(form: FormData) {
  const id = Number(s(form, "shopId"));
  await scanShop(id);
  if (process.env.APIFY_TOKEN && form.get("ads")) {
    const [shop] = await sql<{ domain: string }[]>`select domain from shops where id = ${id}`;
    await collectMetaForShop(id, shop.domain, 60);
    await refreshAdRollups();
  }
  await computeEstimates();
  revalidatePath(`/shops/${id}`);
}

export async function scanAllAdsAction(form: FormData) {
  const id = Number(s(form, "shopId"));
  await collectAllForShop(id).catch(() => null);
  await computeEstimates();
  revalidatePath(`/shops/${id}`);
}

export async function createFolderAction(form: FormData) {
  const name = s(form, "name");
  if (name) await sql`insert into folders (name) values (${name})`;
  revalidatePath("/folders");
}

export async function deleteFolderAction(form: FormData) {
  await sql`delete from folders where id = ${Number(s(form, "folderId"))}`;
  revalidatePath("/folders");
  redirect("/folders");
}

export async function saveToFolderAction(form: FormData) {
  let folderId = Number(s(form, "folderId"));
  const newName = s(form, "newFolder");
  if (newName) {
    const [f] = await sql<{ id: number }[]>`insert into folders (name) values (${newName}) returning id`;
    folderId = Number(f.id);
  }
  if (!folderId) return;
  await sql`insert into folder_items (folder_id, item_type, item_id) values (${folderId}, ${s(form, "type")}, ${s(form, "id")})
    on conflict do nothing`;
  revalidatePath("/folders", "layout");
}

export async function removeFromFolderAction(form: FormData) {
  await sql`delete from folder_items where folder_id = ${Number(s(form, "folderId"))} and item_type = ${s(form, "type")} and item_id = ${s(form, "id")}`;
  revalidatePath("/folders", "layout");
}

export async function addSearchAction(form: FormData) {
  const queries = s(form, "query").split(/\n|,/).map((q) => q.trim()).filter(Boolean);
  for (const q of queries)
    await sql`insert into ad_searches (platform, query, country) values (${s(form, "platform") || "meta"}, ${q}, ${s(form, "country") || "ALL"})
      on conflict do nothing`;
  revalidatePath("/settings");
}

export async function toggleSearchAction(form: FormData) {
  await sql`update ad_searches set enabled = not enabled where id = ${Number(s(form, "id"))}`;
  revalidatePath("/settings");
}

export async function deleteSearchAction(form: FormData) {
  await sql`delete from ad_searches where id = ${Number(s(form, "id"))}`;
  revalidatePath("/settings");
}

export async function markAlertsSeenAction() {
  await sql`update alerts set seen = true where not seen`;
  revalidatePath("/", "layout");
}

export async function loginAction(form: FormData) {
  const pw = s(form, "password");
  if (!process.env.APP_PASSWORD || pw !== process.env.APP_PASSWORD) redirect("/login?error=1");
  (await cookies()).set("ss_session", await sessionToken(), {
    httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", maxAge: 60 * 60 * 24 * 60, path: "/",
  });
  redirect(s(form, "next") || "/");
}

export async function logoutAction() {
  (await cookies()).delete("ss_session");
  redirect("/login");
}

export async function runStepAction(form: FormData) {
  const { runStep, STEPS } = await import("./collect/jobs");
  const step = s(form, "step");
  if (!STEPS[step]) return;
  if (step === "traffic" || step === "trustpilot") process.env.FORCE_WEEKLY = "1";
  await runStep(step, 270_000);
  revalidatePath("/", "layout");
}
