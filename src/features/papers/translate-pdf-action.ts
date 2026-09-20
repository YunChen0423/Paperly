"use server";

import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { getPaper, updatePaper } from "./paper-service";
import { fetchPaperFile, uploadPaperFile } from "@/lib/storage/paper-files";

const MAX_PDF_BYTES = 50_000_000;

export type TranslationStatus = {
  state: "idle" | "running" | "ready" | "error";
  progress: number;
  stage: string;
  current: number | null;
  total: number | null;
  url: string | null;
  error: string | null;
};

type PendingTranslation = { paperId: string; pdfSource: string; job: TranslationStatus };
const jobStore = globalThis as typeof globalThis & {
  __paperlyTranslationJobs?: Map<string, TranslationStatus>;
  __paperlyTranslationQueue?: PendingTranslation[];
  __paperlyTranslationActive?: boolean;
};
const jobs = jobStore.__paperlyTranslationJobs ??= new Map<string, TranslationStatus>();
const queue = jobStore.__paperlyTranslationQueue ??= [];

function status(state: TranslationStatus["state"]): TranslationStatus {
  return { state, progress: 0, stage: "", current: null, total: null, url: null, error: null };
}

function runOfflineTranslator(input: string, outputDirectory: string, onProgress: (progress: { progress: number; stage: string; current: number | null; total: number | null }) => void): Promise<void> {
  const root = process.cwd();
  const python = join(root, ".venv-pdf2zh", "bin", "python");
  const wrapper = join(root, "scripts", "pdf2zh-local.py");
  return new Promise((resolve, reject) => {
    const child = spawn(python, [wrapper, input, "-li", "en", "-lo", "zh", "-s", "argos", "-o", outputDirectory, "-t", "1"], {
      cwd: root,
      env: {
        ...process.env,
        XDG_DATA_HOME: join(root, ".local-pdf2zh", "data"),
        XDG_CONFIG_HOME: join(root, ".local-pdf2zh", "config"),
        XDG_CACHE_HOME: join(root, ".local-pdf2zh", "cache"),
      },
      stdio: ["ignore", "ignore", "pipe"],
    });
    let pending = "";
    child.stderr?.on("data", (chunk: Buffer) => {
      pending += chunk.toString();
      const lines = pending.split(/\r?\n/);
      pending = lines.pop() ?? "";
      for (const line of lines) {
        const marker = line.indexOf("PAPERLY_PROGRESS:");
        if (marker < 0) continue;
        try {
          const event = JSON.parse(line.slice(marker + "PAPERLY_PROGRESS:".length));
          onProgress({ progress: Math.min(99, Math.max(0, Number(event.progress) || 0)), stage: String(event.stage || ""), current: event.current == null ? null : Number(event.current), total: event.total == null ? null : Number(event.total) });
        } catch { /* Ignore malformed progress, not the translation itself. */ }
      }
    });
    const timeout = setTimeout(() => child.kill("SIGTERM"), 15 * 60_000);
    child.on("error", (error) => {
      clearTimeout(timeout);
      reject((error as NodeJS.ErrnoException).code === "ENOENT" ? new Error("本地翻译器未安装；请运行 sh scripts/setup-pdf-translator.sh") : error);
    });
    child.on("exit", (code) => {
      clearTimeout(timeout);
      if (code === 0) resolve();
      else reject(new Error(code === null ? "PDF 翻译超时" : `PDF 翻译失败（退出码 ${code}）`));
    });
  });
}

async function translatePdf(paperId: string, pdfSource: string, job: TranslationStatus): Promise<string> {
  job.stage = "下载原文";
  const response = await fetchPaperFile(pdfSource, { signal: AbortSignal.timeout(30_000) });
  if (!response.ok || Number(response.headers.get("content-length") || 0) > MAX_PDF_BYTES) throw new Error("PDF 不可读取或超过 50 MB");
  const bytes = await response.arrayBuffer();
  if (bytes.byteLength > MAX_PDF_BYTES) throw new Error("PDF 超过 50 MB");

  const directory = await mkdtemp(join(tmpdir(), "paperly-translation-"));
  try {
    const input = join(directory, "paper.pdf");
    await writeFile(input, Buffer.from(bytes));
    job.stage = "解析与翻译 PDF";
    await runOfflineTranslator(input, directory, (progress) => Object.assign(job, progress));
    job.stage = "保存译文到 Supabase";
    job.progress = 99;
    const translated = await readFile(join(directory, "paper-mono.pdf"));
    if (translated.byteLength > 100_000_000) throw new Error("译文 PDF 超过 100 MB");
    const url = await uploadPaperFile(paperId, "translation", translated, "application/pdf");
    const latestPaper = await getPaper(paperId);
    if (!latestPaper) throw new Error("论文已不存在");
    await updatePaper(paperId, { ai_values: { ...latestPaper.ai_values, __translated_pdf_url: url, __translated_pdf_source: pdfSource } });
    return url;
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

async function drainTranslationQueue(): Promise<void> {
  if (jobStore.__paperlyTranslationActive) return;
  jobStore.__paperlyTranslationActive = true;
  try {
    for (let pending = queue.shift(); pending; pending = queue.shift()) {
      pending.job.stage = "下载原文";
      try {
        const url = await translatePdf(pending.paperId, pending.pdfSource, pending.job);
        Object.assign(pending.job, { state: "ready", progress: 100, stage: "已保存", url });
      } catch (error) {
        Object.assign(pending.job, { state: "error", error: error instanceof Error ? error.message : "PDF 翻译失败" });
      }
    }
  } finally {
    jobStore.__paperlyTranslationActive = false;
    if (queue.length) void drainTranslationQueue();
  }
}

export async function startTranslatePdfAction(paperId: string): Promise<TranslationStatus> {
  const paper = await getPaper(paperId);
  if (!paper?.pdf_source) throw new Error("找不到论文 PDF");
  const cached = paper.ai_values.__translated_pdf_url;
  if (typeof cached === "string" && paper.ai_values.__translated_pdf_source === paper.pdf_source) {
    return { ...status("ready"), progress: 100, url: cached };
  }
  const existing = jobs.get(paperId);
  if (existing?.state === "running") return { ...existing };
  const job = status("running");
  job.stage = "排队中";
  jobs.set(paperId, job);
  queue.push({ paperId, pdfSource: paper.pdf_source, job });
  void drainTranslationQueue();
  return { ...job };
}

export async function getTranslatePdfStatusAction(paperId: string): Promise<TranslationStatus> {
  return { ...(jobs.get(paperId) ?? status("idle")) };
}
