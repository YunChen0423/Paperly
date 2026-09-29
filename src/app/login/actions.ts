"use server";

import { redirect } from "next/navigation";
import { createUserClient } from "@/lib/auth/server";
import { getAdminClient } from "@/lib/db/client";

function validEmail(form: FormData): string | null {
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 254 ? email : null;
}

export async function signInWithPassword(form: FormData): Promise<void> {
  const email = validEmail(form);
  const password = String(form.get("password") ?? "");
  if (!email) redirect("/login?error=email");
  if (!password) redirect("/login?error=credentials");
  const client = await createUserClient();
  const { error } = await client.auth.signInWithPassword({ email, password });
  if (error) redirect("/login?error=credentials");
  redirect("/library");
}

export async function sendPasswordReset(form: FormData): Promise<void> {
  const email = validEmail(form);
  if (!email) redirect("/login?error=email");
  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3002";
  const client = await createUserClient();
  const { error } = await client.auth.resetPasswordForEmail(email, {
    redirectTo: new URL("/auth/callback", siteUrl).toString(),
  });
  if (error) {
    console.warn("[Paperly auth] Password email was not sent", {
      code: error.code ?? "unknown",
      status: error.status ?? "unknown",
    });
    redirect(`/login?error=send&reason=${encodeURIComponent(error.code ?? "unknown")}`);
  }
  redirect("/login?reset=1");
}

export async function setPassword(form: FormData): Promise<void> {
  const password = String(form.get("password") ?? "");
  const confirmation = String(form.get("passwordConfirmation") ?? "");
  if (password !== confirmation) redirect("/auth/set-password?error=mismatch");
  if (password.length < 10 || !/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
    redirect("/auth/set-password?error=weak");
  }

  const client = await createUserClient();
  const { data: userData, error: userError } = await client.auth.getUser();
  const userId = userData.user?.id;
  if (userError || !userId) redirect("/login?error=session");

  const admin = getAdminClient();
  const { data: member, error: memberError } = await admin.from("app_members")
    .select("active")
    .eq("user_id", userId)
    .maybeSingle();
  if (memberError || !member?.active) {
    await client.auth.signOut();
    redirect("/login?error=not-invited");
  }

  const { error: passwordError } = await client.auth.updateUser({ password });
  if (passwordError) {
    console.warn("[Paperly auth] Password update failed", { code: passwordError.code ?? "unknown" });
    redirect(`/auth/set-password?error=update&reason=${encodeURIComponent(passwordError.code ?? "unknown")}`);
  }
  const { error: readyError } = await admin.from("app_members")
    .update({ password_set_at: new Date().toISOString() })
    .eq("user_id", userId);
  if (readyError) redirect("/auth/set-password?error=save");
  redirect("/library");
}

export async function signOutAction(): Promise<void> {
  const client = await createUserClient();
  await client.auth.signOut();
  redirect("/login");
}
