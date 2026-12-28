import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { supabaseConfig } from "@/lib/supabase/config";
import { supabaseServerFetch } from "@/lib/supabase/fetch";

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if (
    pathname === "/api/workspaces"
    || pathname.startsWith("/api/workspaces/")
    || pathname === "/api/announcements"
    || pathname.startsWith("/api/announcements/")
    || pathname === "/api/requests"
    || pathname.startsWith("/api/requests/")
    || pathname === "/api/meetings"
    || pathname.startsWith("/api/meetings/")
    || pathname === "/api/timeline"
    || pathname.startsWith("/api/timeline/")
    || pathname === "/api/reports"
    || pathname.startsWith("/api/reports/")
    || pathname === "/api/recruitment"
    || pathname.startsWith("/api/recruitment/")
  ) {
    const response = NextResponse.next();
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  }

  const config = supabaseConfig();
  if (!config) return NextResponse.next();

  let response = NextResponse.next({ request });
  const supabase = createServerClient(config.url, config.key, {
    global: { fetch: supabaseServerFetch },
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll(values, headers) {
        for (const { name, value } of values) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        for (const { name, value, options } of values) response.cookies.set(name, value, options);
        for (const [name, value] of Object.entries(headers ?? {})) response.headers.set(name, value);
      },
    },
  });

  await supabase.auth.getClaims();
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}

export const config = {
  matcher: [
    "/workspace/:path*",
    "/api/workspaces/:path*",
    "/api/announcements/:path*",
    "/api/requests/:path*",
    "/api/meetings/:path*",
    "/api/timeline/:path*",
    "/api/reports/:path*",
    "/api/recruitment/:path*",
    "/setup-password",
  ],
};
