import { createClient } from "@supabase/supabase-js";
import nextEnv from "@next/env";

nextEnv.loadEnvConfig(process.cwd());
const { NEXT_PUBLIC_SUPABASE_URL: url, SUPABASE_SERVICE_ROLE_KEY: key } = process.env;
if (!url || !key) throw new Error("Supabase admin configuration is missing");

const db = createClient(url, key, { auth: { persistSession: false } });
const { count, error: countError } = await db.from("app_members")
  .select("password_set_at", { count: "exact", head: true })
  .eq("active", true);
if (countError) throw new Error(`Could not inspect memberships: ${countError.code ?? countError.message ?? "unknown error"}`);

console.log(`Active members requiring password setup: ${count ?? 0}`);
if (!process.argv.includes("--apply")) process.exit(0);

const { error } = await db.from("app_members")
  .update({ password_set_at: null })
  .eq("active", true);
if (error) throw new Error(`Could not require password setup: ${error.code}`);
console.log("Password setup is now required for every active member");
