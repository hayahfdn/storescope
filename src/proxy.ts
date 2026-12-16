import { NextResponse, type NextRequest } from "next/server";
import { sessionToken } from "./lib/auth";

export async function proxy(req: NextRequest) {
  if (!process.env.APP_PASSWORD) return NextResponse.next(); // no password set: open (local dev)
  const { pathname } = req.nextUrl;
  if (pathname.startsWith("/api/v1/") || pathname === "/api/mcp" || pathname.startsWith("/api/cron/")) return NextResponse.next(); // keys checked in the routes
  if (req.cookies.get("ss_session")?.value === (await sessionToken())) return NextResponse.next();
  const url = req.nextUrl.clone();
  url.pathname = "/login";
  url.search = `?next=${encodeURIComponent(pathname)}`;
  return NextResponse.redirect(url);
}

export const config = {
  matcher: ["/((?!login|_next/static|_next/image|favicon.ico|icon.svg).*)"],
};
