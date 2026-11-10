import { NextRequest, NextResponse } from "next/server";
import { authEnabled, createUserClient } from "@/lib/auth/server";
import { COMPANION_SESSION_COOKIE, verifyCompanionToken } from "@/lib/auth/companion-session";
import { companionOrigin } from "@/lib/companion-origin";
import { getAdminClient } from "@/lib/db/client";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Local unauthenticated previews only. Production presence must survive routing
// browser GETs and desktop POSTs to different server processes.
const registry = globalThis as typeof globalThis & { paperlyCompanionPresence?: Map<string, number> };
const presence = registry.paperlyCompanionPresence ??= new Map<string, number>();
const LEASE_MS = 12000;

export async function GET() {
  let userId = "local";
  if (authEnabled()) {
    const client = await createUserClient();
    const { data, error } = await client.auth.getClaims();
    if (error || !data?.claims?.sub) return NextResponse.json({ active: false }, { status: 401 });
    userId = data.claims.sub;
  }
  let lastSeen = presence.get(userId) ?? 0;
  if (authEnabled()) {
    const { data, error } = await getAdminClient().from("companion_presence")
      .select("last_seen_at").eq("user_id", userId).maybeSingle();
    if (error) return NextResponse.json({ active: null, error: "presence_unavailable" }, { status: 503, headers: { "Cache-Control": "no-store" } });
    lastSeen = data ? Date.parse(data.last_seen_at) : 0;
  }
  const active = Date.now() - lastSeen < LEASE_MS;
  return NextResponse.json({ active }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: NextRequest) {
  const origin = request.headers.get("origin");
  if (origin && origin !== companionOrigin(request.url)) return new NextResponse(null, { status: 403 });
  const session = await verifyCompanionToken(request.cookies.get(COMPANION_SESSION_COOKIE)?.value, "session");
  if (authEnabled() && !session) return new NextResponse(null, { status: 401 });
  const userId = authEnabled() ? session!.userId : "local";
  if (authEnabled()) {
    const table = getAdminClient().from("companion_presence");
    const { error } = request.nextUrl.searchParams.get("active") === "0"
      ? await table.delete().eq("user_id", userId)
      : await table.upsert({ user_id: userId, last_seen_at: new Date().toISOString() });
    return new NextResponse(null, { status: error ? 503 : 204 });
  }
  if (request.nextUrl.searchParams.get("active") === "0") {
    presence.delete(userId);
    return new NextResponse(null, { status: 204 });
  }
  const now = Date.now();
  for (const [id, lastSeen] of presence) if (now - lastSeen > LEASE_MS) presence.delete(id);
  presence.set(userId, now);
  return new NextResponse(null, { status: 204 });
}
