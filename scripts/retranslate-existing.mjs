import { createHash } from "node:crypto";
import { spawn } from "node:child_process";
import { readFile, writeFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";

const root = process.cwd();

async function loadEnvironment() {
  const contents = await readFile(join(root, ".env.local"), "utf8");
  for (const line of contents.split(/\r?\n/)) {
    if (!line || line.trimStart().startsWith("#")) continue;
    const separator = line.indexOf("=");
    if (separator < 1) continue;
    const name = line.slice(0, separator);
    if (process.env[name] !== undefined) continue;
    process.env[name] = line.slice(separator + 1).replace(/^(?:"(.*)"|'(.*)')$/, "$1$2");
  }
}

function required(name) {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`缺少环境变量 ${name}`);
  return value;
}

function databaseHeaders() {
  const key = required("SUPABASE_SERVICE_ROLE_KEY");
  return {
    apikey: key,
    "content-type": "application/json",
    ...(key.startsWith("sb_secret_") ? {} : { authorization: `Bearer ${key}` }),
  };
}

function storageClient() {
  const accountId = required("R2_ACCOUNT_ID");
  return new S3Client({
    region: "auto",
    endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
    credentials: {
      accessKeyId: required("R2_ACCESS_KEY_ID"),
      secretAccessKey: required("R2_SECRET_ACCESS_KEY"),
    },
  });
}

function readVariants(aiValues = {}) {
  try {
    const parsed = JSON.parse(aiValues.__translated_pdf_variants || "{}");
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

async function listLegacyTranslations() {
  const endpoint = `${required("NEXT_PUBLIC_SUPABASE_URL")}/rest/v1/papers?select=id,title,pdf_source,ai_values&order=created_at.asc`;
  const response = await fetch(endpoint, { headers: databaseHeaders() });
  if (!response.ok) throw new Error(`读取论文失败 (${response.status}): ${(await response.text()).slice(0, 300)}`);
  const papers = await response.json();
  return papers.filter((paper) => {
    if (!paper.pdf_source) return false;
    const cached = readVariants(paper.ai_values).hunyuan;
    return !cached || cached.source !== paper.pdf_source || !cached.url;
  });
}

async function downloadOriginal(s3, paper) {
  const internal = /^\/api\/papers\/([0-9a-f-]{36})\/files\/original$/i.exec(paper.pdf_source);
  if (internal) {
    const result = await s3.send(new GetObjectCommand({ Bucket: required("R2_BUCKET"), Key: `papers/${internal[1]}/original.pdf` }));
    if (!result.Body) throw new Error("R2 原文为空");
    return Buffer.from(await result.Body.transformToByteArray());
  }
  const response = await fetch(paper.pdf_source, { signal: AbortSignal.timeout(60_000) });
  if (!response.ok) throw new Error(`下载原文失败 (${response.status})`);
  return Buffer.from(await response.arrayBuffer());
}

function runTranslator(input, directory, config) {
  return new Promise((resolve, reject) => {
    const child = spawn(join(root, ".venv-pdf2zh", "bin", "python"), [
      join(root, "scripts", "pdf2zh-local.py"), input,
      "-li", "en", "-lo", "zh", "-s", "openai", "-o", directory, "-t", "5", "--babeldoc",
    ], {
      cwd: root,
      env: {
        ...process.env,
        PAPERLY_TRANSLATION_MODE: "hunyuan",
        PAPERLY_TRANSLATION_OUTPUT: join(directory, "paper-mono.pdf"),
        PAPERLY_TRANSLATION_RUNTIME_HOME: join(root, ".local-pdf2zh", "runtime-home"),
        OPENAI_API_KEY: config.apiKey,
        OPENAI_BASE_URL: config.baseUrl,
        OPENAI_MODEL: config.model,
        XDG_DATA_HOME: join(root, ".local-pdf2zh", "data"),
        XDG_CONFIG_HOME: join(root, ".local-pdf2zh", "config"),
        XDG_CACHE_HOME: join(root, ".local-pdf2zh", "cache"),
      },
      stdio: ["ignore", "ignore", "pipe"],
    });
    let tail = "";
    let reported = "";
    let lastProgress = -1;
    let lastStage = "";
    const timeout = setTimeout(() => {
      child.kill("SIGTERM");
      setTimeout(() => child.kill("SIGKILL"), 5000).unref();
    }, 20 * 60_000);
    child.stderr.on("data", (chunk) => {
      tail = (tail + chunk.toString()).slice(-8000);
      for (const line of chunk.toString().split(/\r?\n/)) {
        const marker = line.indexOf("PAPERLY_ERROR:");
        if (marker >= 0) reported = line.slice(marker + "PAPERLY_ERROR:".length).trim();
        const progressMarker = line.indexOf("PAPERLY_PROGRESS:");
        if (progressMarker >= 0) {
          try {
            const progress = JSON.parse(line.slice(progressMarker + "PAPERLY_PROGRESS:".length));
            const value = Number(progress.progress) || 0;
            const stage = String(progress.stage || "翻译中");
            if (stage !== lastStage || value >= lastProgress + 5) {
              lastStage = stage;
              lastProgress = value;
              console.log(`  ${value}% ${stage}`);
            }
          } catch { /* Ignore malformed progress only. */ }
        }
      }
    });
    child.once("error", (error) => {
      clearTimeout(timeout);
      reject(error);
    });
    child.once("exit", (code) => {
      clearTimeout(timeout);
      if (code === 0) resolve();
      else reject(new Error(reported || [...tail.matchAll(/PAPERLY_ERROR:([^\r\n]+)/g)].at(-1)?.[1] || (code === null ? "单篇翻译超过 20 分钟" : `翻译进程退出码 ${code}`)));
    });
  });
}

async function saveTranslation(s3, paper, bytes, engine) {
  await s3.send(new PutObjectCommand({
    Bucket: required("R2_BUCKET"),
    Key: `papers/${paper.id}/translation-hunyuan.pdf`,
    Body: bytes,
    ContentType: "application/pdf",
  }));
  const completedAt = new Date().toISOString();
  const url = `/api/papers/${paper.id}/files/translation-hunyuan`;
  const variants = readVariants(paper.ai_values);
  variants.hunyuan = {
    mode: "hunyuan",
    url,
    source: paper.pdf_source,
    engine,
    completedAt,
  };
  const aiValues = {
    ...paper.ai_values,
    __translated_pdf_variants: JSON.stringify(variants),
    __translated_pdf_selected_mode: "hunyuan",
    __translated_pdf_url: url,
    __translated_pdf_source: paper.pdf_source,
    __translated_pdf_engine: engine,
    __translated_pdf_completed_at: completedAt,
    __translated_pdf_validation: "valid",
  };
  const endpoint = `${required("NEXT_PUBLIC_SUPABASE_URL")}/rest/v1/papers?id=eq.${paper.id}`;
  const response = await fetch(endpoint, {
    method: "PATCH",
    headers: { ...databaseHeaders(), prefer: "return=minimal" },
    body: JSON.stringify({ ai_values: aiValues }),
  });
  if (!response.ok) throw new Error(`保存版本信息失败 (${response.status}): ${(await response.text()).slice(0, 300)}`);
}

async function assertChineseTranslation(bytes) {
  const document = await getDocument({ data: new Uint8Array(bytes) }).promise;
  try {
    let text = "";
    for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber++) {
      const page = await document.getPage(pageNumber);
      const content = await page.getTextContent();
      text += content.items.map((item) => "str" in item ? item.str : "").join(" ");
    }
    const han = text.match(/[\u3400-\u9fff]/g)?.length ?? 0;
    const latin = text.match(/[A-Za-z]/g)?.length ?? 0;
    if (han < 100 || han / Math.max(1, han + latin) < 0.12) {
      throw new Error("AI 接口未返回有效中文译文；停止批次，R2 旧文件未被覆盖。请检查 API 余额和模型配置。");
    }
  } finally {
    await document.destroy();
  }
}

await loadEnvironment();
const config = {
  apiKey: required("HUNYUAN_API_KEY"),
  baseUrl: process.env.HUNYUAN_BASE_URL || "https://tokenhub.tencentmaas.com/v1",
  model: process.env.HUNYUAN_MODEL || "hy-mt2-pro",
};
const engine = `hunyuan-academic-v1-${createHash("sha256").update(`${config.baseUrl}|${config.model}`).digest("hex").slice(0, 12)}`;
const papers = await listLegacyTranslations();
const limitArgument = process.argv.find((argument) => argument.startsWith("--limit="));
const limit = limitArgument ? Math.max(1, Number(limitArgument.slice(8)) || 1) : papers.length;
const selected = papers.slice(0, limit);
console.log(`待更新 ${papers.length} 篇，本次处理 ${selected.length} 篇。`);
const s3 = storageClient();
for (const [index, paper] of selected.entries()) {
  const directory = await mkdtemp(join(tmpdir(), "paperly-retranslate-"));
  try {
    console.log(`[${index + 1}/${selected.length}] ${paper.title}`);
    const input = join(directory, "paper.pdf");
    await writeFile(input, await downloadOriginal(s3, paper));
    await runTranslator(input, directory, config);
    const translated = await readFile(join(directory, "paper-mono.pdf"));
    await assertChineseTranslation(translated);
    await saveTranslation(s3, paper, translated, engine);
    console.log(`[${index + 1}/${selected.length}] 已更新`);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}
console.log("批量译文更新完成。");
