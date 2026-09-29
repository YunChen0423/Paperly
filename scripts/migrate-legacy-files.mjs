import { createClient } from "@supabase/supabase-js";
import { S3Client, GetObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import nextEnv from "@next/env";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

nextEnv.loadEnvConfig(process.cwd());
const env = process.env;
const backupIndex = process.argv.indexOf("--backup");
if (backupIndex < 0 || !process.argv[backupIndex + 1]) throw new Error("Use --backup <verified-backup-directory>");
const backup = process.argv[backupIndex + 1];
const manifest = JSON.parse(await readFile(join(backup, "manifest.json"), "utf8"));
const snapshot = JSON.parse(await readFile(join(backup, "database.json"), "utf8"));
const files = new Map(manifest.files.map((file) => [file.path, file]));
const required = ["NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "R2_ACCOUNT_ID", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "R2_BUCKET", "PAPERLY_LEGACY_OWNER_EMAIL"];
if (required.some((name) => !env[name])) throw new Error("Migration configuration is incomplete");
const db = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const r2 = new S3Client({
  region: "auto", endpoint: `https://${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
  credentials: { accessKeyId: env.R2_ACCESS_KEY_ID, secretAccessKey: env.R2_SECRET_ACCESS_KEY },
});
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");

function legacyPath(value) {
  if (typeof value !== "string") return null;
  let parsed;
  try { parsed = new URL(value, "http://localhost"); } catch { return null; }
  const prefix = "/storage/v1/object/public/pdfs/";
  if (parsed.origin !== new URL(env.NEXT_PUBLIC_SUPABASE_URL).origin || !parsed.pathname.startsWith(prefix)) return null;
  const path = decodeURIComponent(parsed.pathname.slice(prefix.length));
  return path.split("/").some((part) => !part || part === "." || part === "..") ? null : path;
}

function candidates(paper) {
  const ai = paper.ai_values ?? {};
  const coverPath = legacyPath(ai.__thumbnail_url);
  return [
    { kind: "original", path: legacyPath(paper.pdf_source), source: paper.pdf_source },
    { kind: "translation", path: legacyPath(ai.__translated_pdf_url), source: ai.__translated_pdf_url },
    { kind: coverPath?.includes("/manual/") ? "cover" : "auto-cover", path: coverPath, source: ai.__thumbnail_url },
  ].filter((item) => item.path);
}

async function findOwner() {
  for (let page = 1; ; page++) {
    const { data, error } = await db.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw error;
    const found = data.users.find((user) => user.email?.toLowerCase() === env.PAPERLY_LEGACY_OWNER_EMAIL.toLowerCase());
    if (found) return found;
    if (data.users.length < 1000) throw new Error("Owner Auth account does not exist");
  }
}

async function verifiedR2Copy(paperId, item) {
  const source = files.get(item.path);
  if (!source) throw new Error(`Referenced file is missing from the backup: ${item.path}`);
  const bytes = await readFile(join(backup, "files", item.path));
  if (sha(bytes) !== source.sha256) throw new Error(`Backup checksum mismatch: ${item.path}`);
  const key = `papers/${paperId}/${item.kind}.${item.kind === "original" || item.kind === "translation" ? "pdf" : "webp"}`;
  let existing;
  try { existing = await r2.send(new GetObjectCommand({ Bucket: env.R2_BUCKET, Key: key })); }
  catch (error) { if (error.$metadata?.httpStatusCode !== 404) throw error; }
  if (existing?.Body) {
    if (sha(Buffer.from(await existing.Body.transformToByteArray())) !== source.sha256) {
      throw new Error(`R2 key already contains different data: ${key}`);
    }
  } else {
    await r2.send(new PutObjectCommand({ Bucket: env.R2_BUCKET, Key: key, Body: bytes,
      ContentType: item.kind === "original" || item.kind === "translation" ? "application/pdf" : "image/webp" }));
    const result = await r2.send(new GetObjectCommand({ Bucket: env.R2_BUCKET, Key: key }));
    if (!result.Body || sha(Buffer.from(await result.Body.transformToByteArray())) !== source.sha256) {
      throw new Error(`R2 verification failed: ${key}`);
    }
  }
  return `/api/papers/${paperId}/files/${item.kind}`;
}

const owner = await findOwner();
const papers = snapshot.papers.filter((paper) => candidates(paper).length);
console.log(`Legacy papers with referenced files: ${papers.length}; objects: ${papers.reduce((sum, paper) => sum + candidates(paper).length, 0)}`);
if (!process.argv.includes("--apply")) {
  console.log("Dry run only. Use --apply after claiming owner data and pausing imports/edits.");
  process.exit(0);
}
for (const saved of papers) {
  const { data: live, error } = await db.from("papers").select("*")
    .eq("id", saved.id).eq("owner_id", owner.id).maybeSingle();
  if (error || !live) throw new Error(`Paper ownership could not be verified: ${saved.id}`);
  if (candidates(live).length === 0) continue;
  for (const item of candidates(saved)) {
    const matching = candidates(live).find((current) => current.kind === item.kind);
    if (matching?.source !== item.source) throw new Error(`File reference changed since backup; take a new backup: ${saved.id}`);
  }
  const migrated = {};
  for (const item of candidates(saved)) migrated[item.kind] = await verifiedR2Copy(saved.id, item);
  const ai = { ...live.ai_values };
  if (migrated.translation) ai.__translated_pdf_url = migrated.translation;
  if (migrated.cover || migrated["auto-cover"]) ai.__thumbnail_url = migrated.cover ?? migrated["auto-cover"];
  if (migrated.original && ai.__translated_pdf_source === live.pdf_source) ai.__translated_pdf_source = migrated.original;
  const { data: changed, error: updateError } = await db.from("papers")
    .update({ pdf_source: migrated.original ?? live.pdf_source, ai_values: ai })
    .eq("id", saved.id).eq("owner_id", owner.id).eq("updated_at", live.updated_at)
    .select("id").maybeSingle();
  if (updateError || !changed) throw new Error(`Could not switch file references: ${saved.id}`);
  console.log(`Verified and switched paper ${saved.id}`);
}
console.log("Migration complete. Old Supabase objects remain untouched for rollback.");
r2.destroy();
