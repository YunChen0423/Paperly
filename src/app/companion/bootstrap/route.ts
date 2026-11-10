import { NextRequest, NextResponse } from "next/server";
import {
  COMPANION_SESSION_COOKIE,
  createCompanionToken,
  verifyCompanionToken,
} from "@/lib/auth/companion-session";

export async function GET(request: NextRequest) {
  const ticket = await verifyCompanionToken(request.nextUrl.searchParams.get("ticket") || undefined, "ticket");
  const returnTo = request.nextUrl.searchParams.get("returnTo") || "/floating-reader?native=1";
  if (!ticket || !returnTo.startsWith("/floating-reader") || returnTo.startsWith("//")) {
    return NextResponse.redirect(new URL("/login?error=companion-session", request.url));
  }

  const response = NextResponse.redirect(new URL(returnTo, request.nextUrl.origin));
  response.cookies.set(COMPANION_SESSION_COOKIE, await createCompanionToken("session", ticket.userId, 30 * 24 * 60 * 60), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: 30 * 24 * 60 * 60,
    path: "/",
  });
  return response;
}
