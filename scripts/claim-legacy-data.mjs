import { createClient } from "@supabase/supabase-js";
import nextEnv from "@next/env";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

nextEnv.loadEnvConfig(process.cwd());
const email = process.env.PAPERLY_LEGACY_OWNER_EMAIL?.trim().toLowerCase();
if (!email) throw new Error("Set PAPERLY_LEGACY_OWNER_EMAIL to the confirmed owner's Auth email");
const { NEXT_PUBLIC_SUPABASE_URL: url, SUPABASE_SERVICE_ROLE_KEY: key } = process.env;
if (!url || !key) throw new Error("Supabase admin configuration is missing");
const db = createClient(url, key, { auth: { persistSession: false } });
const order = [
  "papers", "projects", "field_definitions", "highlights",
  "knowledge_cards", "paper_projects", "knowledge_card_projects",
];

let owner;
for (let page = 1; !owner; page++) {
  const { data, error } = await db.auth.admin.listUsers({ page, perPage: 1000 });
  if (error) throw error;
  owner = data.users.find((user) => user.email?.toLowerCase() === email);
  if (data.users.length < 1000) break;
}
if (!owner) throw new Error("Owner Auth account does not exist; invite it before claiming data");

const counts = {};
for (const table of order) {
  const { count, error } = await db.from(table).select("*", { count: "exact" }).is("owner_id", null).limit(1);
  if (error) throw new Error(`Private-accounts migration is missing or ${table} is unreadable: ${error.code}`);
  counts[table] = count ?? 0;
}
console.log("Unassigned legacy rows:", JSON.stringify(counts));
if (!process.argv.includes("--apply")) {
  console.log("Dry run only. To apply, provide --apply --backup <verified-backup-directory>.");
  process.exit(0);
}
const backupArg = process.argv.indexOf("--backup");
if (backupArg < 0 || !process.argv[backupArg + 1]) throw new Error("A verified --backup directory is required");
const backup = process.argv[backupArg + 1];
const manifest = JSON.parse(await readFile(join(backup, "manifest.json"), "utf8"));
await readFile(join(backup, "database.json"));
for (const table of order) {
  if ((manifest.tables?.[table] ?? -1) < counts[table]) {
    throw new Error(`Backup has fewer ${table} rows than the live database`);
  }
}

const { error: memberError } = await db.from("app_members")
  .upsert({ user_id: owner.id, role: "owner", active: true }, { onConflict: "user_id" });
if (memberError) throw memberError;
for (const table of order) {
  if (!counts[table]) continue;
  const { error } = await db.from(table).update({ owner_id: owner.id }).is("owner_id", null);
  if (error) throw new Error(`Failed to claim ${table}: ${error.code}`);
  console.log(`Claimed ${table}: ${counts[table]}`);
}
console.log("Claim complete. Run a second dry run to verify all counts are zero.");
