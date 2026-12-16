// Minimal stateless MCP server (Streamable HTTP, JSON responses) so Claude and other AI tools can query StoreScope.
import { apiAuthorized, resources } from "@/lib/api";

const common = {
  q: { type: "string", description: "Search text" },
  niche: { type: "string" }, sort: { type: "string" }, page: { type: "number" },
};
const TOOLS = [
  { name: "search_shops", description: "Find Shopify stores. sort: growth|revenue|ads|traffic|products|newest", inputSchema: { type: "object", properties: { ...common, country: { type: "string" }, app: { type: "string" }, minAds: { type: "number" } } }, run: resources.shops },
  { name: "get_shop", description: "Full details for one shop by id, including best sellers and ad stats.", inputSchema: { type: "object", properties: { id: { type: "number" } }, required: ["id"] }, run: resources.shop },
  { name: "search_products", description: "Find winning products. sort: revenue|newest|ads|discount. days = launched within N days.", inputSchema: { type: "object", properties: { ...common, minPrice: { type: "number" }, maxPrice: { type: "number" }, days: { type: "number" }, hasAds: { type: "boolean" }, shop: { type: "number" } } }, run: resources.products },
  { name: "search_ads", description: "Search the ad library. platform: meta|tiktok|google|snap|linkedin|pinterest; status: active|inactive; sort: variants|longest|newest|reach.", inputSchema: { type: "object", properties: { ...common, platform: { type: "string" }, status: { type: "string" }, media: { type: "string" }, minDays: { type: "number" }, shop: { type: "number" } } }, run: resources.ads },
  { name: "search_advertisers", description: "Find advertisers and the stores they promote.", inputSchema: { type: "object", properties: { q: { type: "string" }, platform: { type: "string" }, minAds: { type: "number" } } }, run: resources.advertisers },
];

/* eslint-disable @typescript-eslint/no-explicit-any */
async function handle(msg: any) {
  const reply = (result: unknown) => ({ jsonrpc: "2.0", id: msg.id, result });
  switch (msg.method) {
    case "initialize":
      return reply({ protocolVersion: msg.params?.protocolVersion ?? "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "storescope", version: "0.1.0" } });
    case "tools/list":
      return reply({ tools: TOOLS.map(({ run: _run, ...t }) => t) }); // eslint-disable-line @typescript-eslint/no-unused-vars
    case "tools/call": {
      const tool = TOOLS.find((t) => t.name === msg.params?.name);
      if (!tool) return { jsonrpc: "2.0", id: msg.id, error: { code: -32602, message: "unknown tool" } };
      try {
        const data = await tool.run(msg.params?.arguments ?? {});
        const text = JSON.stringify(data, (k, v) => (k === "raw" ? undefined : v)).slice(0, 90_000);
        return reply({ content: [{ type: "text", text }] });
      } catch (e) {
        return reply({ content: [{ type: "text", text: String(e) }], isError: true });
      }
    }
    case "ping":
      return reply({});
    default:
      return msg.id === undefined ? null : { jsonrpc: "2.0", id: msg.id, error: { code: -32601, message: "method not found" } };
  }
}

export async function POST(req: Request) {
  if (!apiAuthorized(req)) return Response.json({ error: "unauthorized" }, { status: 401 });
  const body = await req.json();
  const out = Array.isArray(body) ? (await Promise.all(body.map(handle))).filter(Boolean) : await handle(body);
  if (out == null || (Array.isArray(out) && !out.length)) return new Response(null, { status: 202 });
  return Response.json(out);
}

export async function GET() {
  return new Response("Method not allowed", { status: 405 });
}
