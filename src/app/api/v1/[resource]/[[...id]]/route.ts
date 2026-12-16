import { apiAuthorized, resources } from "@/lib/api";

export async function GET(req: Request, ctx: RouteContext<"/api/v1/[resource]/[[...id]]">) {
  if (!apiAuthorized(req)) return Response.json({ error: "unauthorized" }, { status: 401 });
  const { resource, id } = await ctx.params;
  const args = Object.fromEntries(new URL(req.url).searchParams);
  try {
    if (resource === "shops" && id?.[0]) return Response.json(await resources.shop({ ...args, id: id[0] }));
    const fn = resources[resource as "shops" | "products" | "ads" | "advertisers"];
    if (!fn || resource === "shop") return Response.json({ error: "unknown resource" }, { status: 404 });
    return Response.json(await fn(args));
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : "error" }, { status: 400 });
  }
}
