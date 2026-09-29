"use server";

import { redirect } from "next/navigation";
import { createUserClient } from "@/lib/auth/server";

export async function sendLoginLink(form: FormData): Promise<void> {
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
    redirect("/login?error=email");
  }
  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3002";
  const client = await createUserClient();
  // Never create an account from the public login page.
  const { error } = await client.auth.signInWithOtp({
    email,
    options: { shouldCreateUser: false, emailRedirectTo: new URL("/auth/callback", siteUrl).toString() },
  });
  if (error) {
    // Keep the address out of logs, but retain enough detail to diagnose provider/rate-limit failures.
    console.warn("[Paperly auth] Login link was not sent", {
      code: error.code ?? "unknown",
      status: error.status ?? "unknown",
    });
    redirect(`/login?error=send&reason=${encodeURIComponent(error.code ?? "unknown")}`);
  }
  // Same response for unknown addresses, so the invitation list is not exposed.
  redirect("/login?sent=1");
}

export async function signOutAction(): Promise<void> {
  const client = await createUserClient();
  await client.auth.signOut();
  redirect("/login");
}
