import { getShop, listAds, listAdvertisers, listProducts, listShops, shopProducts } from "./queries";

export function apiAuthorized(req: Request): boolean {
  const key = process.env.API_KEY;
  if (!key) return false;
  const url = new URL(req.url);
  const given = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? url.searchParams.get("key");
  return given === key;
}

type Args = Record<string, string | number | boolean | undefined>;
const str = (a: Args, k: string) => (a[k] == null || a[k] === "" ? undefined : String(a[k]));
const num = (a: Args, k: string) => (a[k] == null || a[k] === "" || Number.isNaN(Number(a[k])) ? undefined : Number(a[k]));

/** Shared by the REST API and the MCP server. */
export const resources = {
  async shops(a: Args) {
    return listShops({ q: str(a, "q"), niche: str(a, "niche"), country: str(a, "country"), app: str(a, "app"), minAds: num(a, "minAds"), traffic: str(a, "traffic"), sort: str(a, "sort"), page: num(a, "page") });
  },
  async shop(a: Args) {
    const id = num(a, "id");
    if (!id) throw new Error("id required");
    const data = await getShop(id);
    if (!data) return null;
    return { ...data, bestSellers: await shopProducts(id, "bestsellers", 20) };
  },
  async products(a: Args) {
    return listProducts({ q: str(a, "q"), niche: str(a, "niche"), minPrice: num(a, "minPrice"), maxPrice: num(a, "maxPrice"), days: num(a, "days"), hasAds: a.hasAds === true || a.hasAds === "1", shop: num(a, "shop"), sort: str(a, "sort"), page: num(a, "page") });
  },
  async ads(a: Args) {
    const r = await listAds({ q: str(a, "q"), platform: str(a, "platform"), media: str(a, "media"), status: str(a, "status"), minDays: num(a, "minDays"), country: str(a, "country"), shop: num(a, "shop"), niche: str(a, "niche"), sort: str(a, "sort"), page: num(a, "page") });
    return r;
  },
  async advertisers(a: Args) {
    return listAdvertisers({ q: str(a, "q"), platform: str(a, "platform"), minAds: num(a, "minAds"), sort: str(a, "sort"), page: num(a, "page") });
  },
};
