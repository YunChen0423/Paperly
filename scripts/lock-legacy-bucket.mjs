import { createClient } from "@supabase/supabase-js";
import nextEnv from "@next/env";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

nextEnv.loadEnvConfig(process.cwd());
const { NEXT_PUBLIC_SUPABASE_URL: url, SUPABASE_SERVICE_ROLE_KEY: key } = process.env;
if (!url || !key) throw new Error("Supabase admin configuration is missing");
const backupIndex = process.argv.indexOf("--backup");
if (backupIndex < 0 || !process.argv[backupIndex + 1]) throw new Error("A verified --backup directory is required");
await readFile(join(process.argv[backupIndex + 1], "manifest.json"));
const db = createClient(url, key, { auth: { persistSession: false } });

function translationVariantUrls(aiValues) {
  if (typeof aiValues?.__translated_pdf_variants !== "string") return [];
  try {
    const variants = JSON.parse(aiValues.__translated_pdf_variants);
    return Object.values(variants ?? {}).flatMap((variant) =>
      typeof variant?.url === "string" ? [variant.url] : []
    );
  } catch {
    throw new Error("A paper contains an invalid translation variant cache");
  }
}

let checked = 0;
for (let offset = 0; ; offset += 500) {
  const { data, error } = await db.from("papers").select("id,pdf_source,ai_values")
    .order("id").range(offset, offset + 499);
  if (error) throw error;
  for (const paper of data) {
    checked++;
    const values = [
      paper.pdf_source,
      paper.ai_values?.__translated_pdf_url,
      paper.ai_values?.__thumbnail_url,
      ...translationVariantUrls(paper.ai_values),
    ];
    if (values.some((value) => typeof value === "string" && value.includes("/storage/v1/object/public/pdfs/"))) {
      throw new Error(`A paper still references the public bucket: ${paper.id}`);
    }
  }
  if (data.length < 500) break;
}
console.log(`Checked ${checked} papers; no active public-bucket references`);
if (!process.argv.includes("--apply")) {
  console.log("Dry run only. --apply makes the old pdfs bucket private; objects are not deleted.");
  process.exit(0);
}
const { error } = await db.storage.updateBucket("pdfs", { public: false });
if (error) throw error;
console.log("Old pdfs bucket is now private; objects remain available for rollback");
