import { createClient } from "@supabase/supabase-js";
import nextEnv from "@next/env";

nextEnv.loadEnvConfig(process.cwd());
const email = process.env.PAPERLY_INVITE_EMAIL?.trim().toLowerCase();
const role = process.env.PAPERLY_INVITE_ROLE === "owner" ? "owner" : "member";
const siteUrl = process.env.NEXT_PUBLIC_SITE_URL;
const { NEXT_PUBLIC_SUPABASE_URL: url, SUPABASE_SERVICE_ROLE_KEY: key } = process.env;
if (!email || !url || !key || !siteUrl) throw new Error("Invite email, site URL, or Supabase admin configuration is missing");
if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("Invalid invitation email");
const db = createClient(url, key, { auth: { persistSession: false } });
let user;
for (let page = 1; !user; page++) {
  const { data, error } = await db.auth.admin.listUsers({ page, perPage: 1000 });
  if (error) throw error;
  user = data.users.find((candidate) => candidate.email?.toLowerCase() === email);
  if (data.users.length < 1000) break;
}
console.log(`Account ${user ? "already exists" : "will be invited"}; membership role: ${role}`);
if (!process.argv.includes("--apply")) process.exit(0);
if (!user) {
  const { data, error } = await db.auth.admin.inviteUserByEmail(email, {
    redirectTo: new URL("/auth/callback", siteUrl).toString(),
  });
  if (error || !data.user) throw new Error(`Invitation failed: ${error?.message ?? "unknown error"}`);
  user = data.user;
}
const { error } = await db.from("app_members")
  .upsert({ user_id: user.id, role, active: true }, { onConflict: "user_id" });
if (error) throw new Error(`Could not grant membership: ${error.code}`);
console.log("Invitation and membership ready");
