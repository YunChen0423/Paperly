"use server";

import { redirect } from "next/navigation";
import { createUserClient } from "@/lib/auth/server";
import { getAdminClient } from "@/lib/db/client";

export type PasswordSetupResult = {
  ok: boolean;
  error?: "email" | "weak" | "mismatch" | "not-invited" | "rate-limit" | "send" | "code" | "save";
};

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
  if (error) {
    console.warn("[Paperly auth] Password sign-in failed", {
      code: error.code ?? "unknown",
      status: error.status ?? "unknown",
    });
    const reason = error.code === "email_not_confirmed"
      ? "unconfirmed"
      : error.status === 0 || (error.status ?? 0) >= 500
        ? "unavailable"
        : "credentials";
    redirect(`/login?error=${reason}`);
  }
  redirect("/library");
}

function validPassword(form: FormData): { password: string; error?: "weak" | "mismatch" } {
  const password = String(form.get("password") ?? "");
  const confirmation = String(form.get("passwordConfirmation") ?? "");
  if (password !== confirmation) return { password, error: "mismatch" };
  if (password.length < 10 || !/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
    return { password, error: "weak" };
  }
  return { password };
}

async function activeInvitedUser(email: string) {
  const admin = getAdminClient();
  let userId: string | null = null;
  for (let page = 1; !userId; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) return null;
    userId = data.users.find((user) => user.email?.toLowerCase() === email)?.id ?? null;
    if (data.users.length < 1000) break;
  }
  if (!userId) return null;
  const { data, error } = await admin.from("app_members")
    .select("active")
    .eq("user_id", userId)
    .maybeSingle();
  return !error && data?.active ? userId : null;
}

export async function sendPasswordSetupOtp(form: FormData): Promise<PasswordSetupResult> {
  const email = validEmail(form);
  if (!email) return { ok: false, error: "email" };
  const password = validPassword(form);
  if (password.error) return { ok: false, error: password.error };
  if (!await activeInvitedUser(email)) return { ok: false, error: "not-invited" };

  const client = await createUserClient();
  const { error } = await client.auth.signInWithOtp({
    email,
    options: { shouldCreateUser: false },
  });
  if (error) {
    console.warn("[Paperly auth] Password setup code was not sent", {
      code: error.code ?? "unknown",
      status: error.status ?? "unknown",
    });
    return {
      ok: false,
      error: error.code === "over_email_send_rate_limit" ? "rate-limit" : "send",
    };
  }
  return { ok: true };
}

export async function verifyPasswordSetupOtp(form: FormData): Promise<PasswordSetupResult> {
  const email = validEmail(form);
  const token = String(form.get("token") ?? "").trim();
  const password = validPassword(form);
  if (!email) return { ok: false, error: "email" };
  if (password.error) return { ok: false, error: password.error };
  if (!/^\d{6,12}$/.test(token)) return { ok: false, error: "code" };

  const client = await createUserClient();
  const { data: verified, error: verifyError } = await client.auth.verifyOtp({
    email,
    token,
    type: "email",
  });
  const userId = verified.user?.id;
  if (verifyError || !userId) return { ok: false, error: "code" };

  const invitedUserId = await activeInvitedUser(email);
  if (!invitedUserId || invitedUserId !== userId) {
    await client.auth.signOut();
    return { ok: false, error: "not-invited" };
  }
  const { error: passwordError } = await client.auth.updateUser({ password: password.password });
  if (passwordError) return { ok: false, error: "save" };

  const { error: readyError } = await getAdminClient().from("app_members")
    .update({ password_set_at: new Date().toISOString() })
    .eq("user_id", userId);
  if (readyError) return { ok: false, error: "save" };
  redirect("/library");
}

export async function setPassword(form: FormData): Promise<void> {
  const password = validPassword(form);
  if (password.error === "mismatch") redirect("/auth/set-password?error=mismatch");
  if (password.error === "weak") redirect("/auth/set-password?error=weak");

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

  const { error: passwordError } = await client.auth.updateUser({ password: password.password });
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
