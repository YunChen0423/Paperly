import { NextRequest, NextResponse } from "next/server";
import { authEnabled, createUserClient } from "@/lib/auth/server";
import { COMPANION_SESSION_COOKIE, verifyCompanionToken } from "@/lib/auth/companion-session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Ephemeral UI hints only. A missing/expired heartbeat always leaves the launch
// control available; this registry never grants access to documents or actions.
const registry = globalThis as typeof globalThis & { paperlyCompanionPresence?: Map<string, number> };
const presence = registry.paperlyCompanionPresence ??= new Map<string, number>();
const LEASE_MS = 5000;

export async function GET() {
  let userId = "local";
  if (authEnabled()) {
    const client = await createUserClient();
    const { data, error } = await client.auth.getClaims();
    if (error || !data?.claims?.sub) return NextResponse.json({ active: false }, { status: 401 });
    userId = data.claims.sub;
  }
  const active = Date.now() - (presence.get(userId) ?? 0) < LEASE_MS;
  return NextResponse.json({ active }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: NextRequest) {
  const origin = request.headers.get("origin");
  if (origin && origin !== request.nextUrl.origin) return new NextResponse(null, { status: 403 });
  const session = await verifyCompanionToken(request.cookies.get(COMPANION_SESSION_COOKIE)?.value, "session");
  if (authEnabled() && !session) return new NextResponse(null, { status: 401 });
  const userId = authEnabled() ? session!.userId : "local";
  if (request.nextUrl.searchParams.get("active") === "0") {
    presence.delete(userId);
    return new NextResponse(null, { status: 204 });
  }
  const now = Date.now();
  for (const [id, lastSeen] of presence) if (now - lastSeen > LEASE_MS) presence.delete(id);
  presence.set(userId, now);
  return new NextResponse(null, { status: 204 });
}
