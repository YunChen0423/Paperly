import { createClient } from "@supabase/supabase-js";
import nextEnv from "@next/env";
import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { join, dirname } from "node:path";

nextEnv.loadEnvConfig(process.cwd());
const { NEXT_PUBLIC_SUPABASE_URL: url, SUPABASE_SERVICE_ROLE_KEY: key } = process.env;
if (!url || !key) throw new Error("Supabase admin configuration is missing");
const db = createClient(url, key, { auth: { persistSession: false } });
const tables = {
  papers: ["id"], projects: ["id"], field_definitions: ["id"],
  highlights: ["id"], knowledge_cards: ["id"],
  paper_projects: ["paper_id", "project_id"],
  knowledge_card_projects: ["knowledge_card_id", "project_id"],
};
const destination = join(process.cwd(), "backups", new Date().toISOString().replace(/[:.]/g, "-"));

async function allRows(table, sortColumns) {
  const rows = [];
  for (let offset = 0; ; offset += 500) {
    let query = db.from(table).select("*").range(offset, offset + 499);
    for (const column of sortColumns) query = query.order(column);
    const { data, error } = await query;
    if (error) throw new Error(`Could not back up ${table}: ${error.code}`);
    rows.push(...data);
    if (data.length < 500) return rows;
  }
}

function legacyPath(value) {
  if (typeof value !== "string") return null;
  let parsed;
  try { parsed = new URL(value, "http://localhost"); } catch { return null; }
  const expected = new URL(url);
  const prefix = "/storage/v1/object/public/pdfs/";
  if (parsed.origin !== expected.origin || !parsed.pathname.startsWith(prefix)) return null;
  const path = decodeURIComponent(parsed.pathname.slice(prefix.length));
  return path.split("/").some((part) => !part || part === "." || part === "..") ? null : path;
}

const snapshot = {};
for (const [table, columns] of Object.entries(tables)) snapshot[table] = await allRows(table, columns);
await mkdir(destination, { recursive: true });
await writeFile(join(destination, "database.json"), JSON.stringify(snapshot, null, 2));

const paths = new Set();
for (const paper of snapshot.papers) {
  for (const value of [paper.pdf_source, paper.ai_values?.__translated_pdf_url, paper.ai_values?.__thumbnail_url]) {
    const path = legacyPath(value);
    if (path) paths.add(path);
  }
}
const files = [];
for (const path of paths) {
  const { data, error } = await db.storage.from("pdfs").download(path);
  if (error || !data) throw new Error(`Could not back up a referenced storage object: ${path}`);
  const bytes = Buffer.from(await data.arrayBuffer());
  const target = join(destination, "files", path);
  await mkdir(dirname(target), { recursive: true });
  await writeFile(target, bytes);
  files.push({ path, bytes: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex") });
}
await writeFile(join(destination, "manifest.json"), JSON.stringify({
  created_at: new Date().toISOString(),
  tables: Object.fromEntries(Object.entries(snapshot).map(([table, rows]) => [table, rows.length])),
  files,
}, null, 2));
console.log(`Backup complete: ${destination}; ${files.length} referenced files`);
