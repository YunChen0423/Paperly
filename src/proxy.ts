import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

export async function proxy(request: NextRequest) {
  const path = request.nextUrl.pathname;
  if (path === "/api/health") {
    return NextResponse.next({ request });
  }

  if (process.env.PAPERLY_AUTH_ENABLED !== "true") {
    return process.env.NODE_ENV === "production"
      ? new NextResponse("Authentication is not configured", { status: 503 })
      : NextResponse.next({ request });
  }

  let response = NextResponse.next({ request });
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() { return request.cookies.getAll(); },
        setAll(values) {
          values.forEach(({ name, value }) => request.cookies.set(name, value));
          response = NextResponse.next({ request });
          values.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
        },
      },
    },
  );

  const publicPath = path === "/login" || path.startsWith("/auth/");
  const { data } = await supabase.auth.getClaims();
  const userId = data?.claims?.sub;
  let allowed = false;
  if (userId) {
    const { data: member } = await supabase.from("app_members")
      .select("active")
      .eq("user_id", userId)
      .maybeSingle();
    allowed = member?.active === true;
  }
  if (publicPath) {
    if (path === "/login" && allowed) {
      const redirect = NextResponse.redirect(new URL("/library", request.url));
      response.headers.getSetCookie().forEach((cookie) => redirect.headers.append("set-cookie", cookie));
      return redirect;
    }
    return response;
  }
  if (allowed) return response;
  const denied = path.startsWith("/api/")
    ? NextResponse.json({ error: "Unauthorized" }, { status: userId ? 403 : 401 })
    : NextResponse.redirect(new URL(userId ? "/login?error=not-invited" : "/login", request.url));
  response.headers.getSetCookie().forEach((cookie) => denied.headers.append("set-cookie", cookie));
  return denied;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|mjs)$).*)"],
};
