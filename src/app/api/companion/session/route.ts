import { NextRequest, NextResponse } from "next/server";
import { currentMember } from "@/lib/auth/server";
import { createCompanionToken } from "@/lib/auth/companion-session";
import { companionOrigin } from "@/lib/companion-origin";

export async function GET(request: NextRequest) {
  const member = await currentMember();
  if (!member) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const returnTo = request.nextUrl.searchParams.get("returnTo") || "/floating-reader?native=1";
  if (!returnTo.startsWith("/floating-reader") || returnTo.startsWith("//")) {
    return NextResponse.json({ error: "Invalid reader destination" }, { status: 400 });
  }

  const ticket = await createCompanionToken("ticket", member.id, 120);
  const origin = companionOrigin(request.url);
  const bootstrap = new URL("/companion/bootstrap", origin);
  bootstrap.searchParams.set("ticket", ticket);
  bootstrap.searchParams.set("returnTo", returnTo);
  const universalUrl = new URL("/open/reader", origin);
  universalUrl.searchParams.set("ticket", ticket);
  universalUrl.searchParams.set("returnTo", returnTo);
  return NextResponse.json({
    url: bootstrap.toString(),
    universalUrl: universalUrl.toString(),
  });
}
