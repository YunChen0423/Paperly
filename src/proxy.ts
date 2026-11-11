import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { COMPANION_SESSION_COOKIE, verifyCompanionToken } from "@/lib/auth/companion-session";

function isTransientAuthNetworkError(error: unknown): boolean {
  const message = error instanceof Error
    ? `${error.name}: ${error.message} ${error.cause instanceof Error ? error.cause.message : ""}`
    : String(error);
  return /network error|fetch failed|ECONNRESET|ETIMEDOUT|UND_ERR|ENOTFOUND|EAI_AGAIN/i.test(message);
}

export async function proxy(request: NextRequest) {
  const path = request.nextUrl.pathname;
  // Machine-to-machine endpoints perform their own secret validation and do
  // not carry a browser Supabase session.
  if (path === "/api/health"
    || path === "/api/discovery/run"
    || path === "/api/apple-app-site-association"
    || path === "/.well-known/apple-app-site-association"
    || path === "/open/reader"
    || path === "/companion/bootstrap") {
    return NextResponse.next({ request });
  }

  const companionPath = path === "/floating-reader"
    || path.startsWith("/floating-reader/")
    || path === "/api/reading-suggestions"
    || path === "/api/companion/status"
    || path.startsWith("/api/papers/");
  if (companionPath) {
    const companionSession = await verifyCompanionToken(
      request.cookies.get(COMPANION_SESSION_COOKIE)?.value,
      "session",
    );
    if (companionSession) return NextResponse.next({ request });
  }

  if (process.env.PAPERLY_AUTH_ENABLED !== "true") {
    return process.env.NODE_ENV === "production"
      ? new NextResponse("Authentication is not configured", { status: 503 })
      : NextResponse.next({ request });
  }

  // An anonymous visit (including the login Server Action POST) has no session
  // to refresh or authorize. Avoid a remote Supabase round trip before the
  // password request itself; authenticated visits still take the full path.
  const hasAuthSession = request.cookies.getAll().some(({ name }) =>
    /^sb-.*-auth-token(?:\.\d+)?$/.test(name)
  );
  if (path === "/login" && !hasAuthSession) {
    return NextResponse.next({ request });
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

  const callbackPath = path === "/auth/callback";
  const passwordPath = path === "/auth/set-password";
  let claims: Awaited<ReturnType<typeof supabase.auth.getClaims>>;
  try {
    claims = await supabase.auth.getClaims();
  } catch (error) {
    if (!isTransientAuthNetworkError(error)) throw error;
    // Local development should remain usable during a transient Supabase
    // outage when a browser session already exists. Server pages have their
    // own read-only unavailable state, so the permanent Desktop Reader entry
    // can still render. Production never bypasses authentication.
    if (process.env.NODE_ENV !== "production" && hasAuthSession) {
      process.stderr.write(`[Paperly] Supabase auth temporarily unavailable; allowing local session path=${path}\n`);
      return path === "/login"
        ? NextResponse.redirect(new URL("/library", request.url))
        : response;
    }
    return new NextResponse("Authentication service temporarily unavailable", {
      status: 503,
      headers: { "Retry-After": "3" },
    });
  }
  if (claims.error && isTransientAuthNetworkError(claims.error)) {
    if (process.env.NODE_ENV !== "production" && hasAuthSession) {
      process.stderr.write(`[Paperly] Supabase auth temporarily unavailable; allowing local session path=${path}\n`);
      return path === "/login"
        ? NextResponse.redirect(new URL("/library", request.url))
        : response;
    }
    return new NextResponse("Authentication service temporarily unavailable", {
      status: 503,
      headers: { "Retry-After": "3" },
    });
  }
  const { data } = claims;
  const userId = data?.claims?.sub;
  let active = false;
  let passwordReady = false;
  if (userId) {
    const { data: member } = await supabase.from("app_members")
      .select("active,password_set_at")
      .eq("user_id", userId)
      .maybeSingle();
    active = member?.active === true;
    passwordReady = active && Boolean(member?.password_set_at);
  }
  if (callbackPath) return response;
  if (path === "/login") {
    if (passwordReady || active) {
      const redirect = NextResponse.redirect(new URL(passwordReady ? "/library" : "/auth/set-password", request.url));
      response.headers.getSetCookie().forEach((cookie) => redirect.headers.append("set-cookie", cookie));
      return redirect;
    }
    return response;
  }
  if (passwordPath) {
    if (active) return response;
    const redirect = NextResponse.redirect(new URL(userId ? "/login?error=not-invited" : "/login", request.url));
    response.headers.getSetCookie().forEach((cookie) => redirect.headers.append("set-cookie", cookie));
    return redirect;
  }
  if (passwordReady) return response;
  if (active) {
    const redirect = NextResponse.redirect(new URL("/auth/set-password", request.url));
    response.headers.getSetCookie().forEach((cookie) => redirect.headers.append("set-cookie", cookie));
    return redirect;
  }
  const denied = path.startsWith("/api/")
    ? NextResponse.json({ error: "Unauthorized" }, { status: userId ? 403 : 401 })
    : NextResponse.redirect(new URL(userId ? "/login?error=not-invited" : "/login", request.url));
  response.headers.getSetCookie().forEach((cookie) => denied.headers.append("set-cookie", cookie));
  return denied;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|downloads/|.*\\.(?:svg|png|jpg|jpeg|gif|webp|mjs)$).*)"],
};
