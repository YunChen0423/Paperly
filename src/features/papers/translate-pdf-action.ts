"use server";

import { spawn, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, open, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createHash } from "node:crypto";
import { getPaper, updatePaper } from "./paper-service";
import { fetchPaperFile, paperFileUrl, readablePaperFileUrl, signedPaperUploadUrl, uploadPaperFile } from "@/lib/storage/paper-files";
import { extractPdfTextFromBuffer } from "@/lib/pdf/parser";
import { encodeTranslationVariants, validTranslationVariants, type TranslationMode } from "./translation-cache";
import { authEnabled, currentMember } from "@/lib/auth/server";
import { getAdminClient } from "@/lib/db/client";
import { TABLES } from "@/lib/db/schema";
import { consumeAiQuota } from "@/lib/ai/client";

const MAX_PDF_BYTES = 50_000_000;
export type { TranslationMode } from "./translation-cache";

function translationConfig(mode: TranslationMode) {
  const local = mode === "local";
  const model = local
    ? process.env.PDF_TRANSLATION_LOCAL_MODEL || "qwen3:8b"
    : process.env.HUNYUAN_MODEL || "hy-mt2-pro";
  const baseUrl = (local
    ? process.env.OLLAMA_BASE_URL || "http://127.0.0.1:11434"
    : process.env.HUNYUAN_BASE_URL || "https://tokenhub.tencentmaas.com/v1"
  ).replace(/\/$/, "");
  const apiKey = local
    ? "ollama"
    : process.env.HUNYUAN_API_KEY;
  if (!local && !apiKey && !process.env.PDF_TRANSLATION_WORKER_URL) {
    throw new Error("尚未配置混元翻译，请填写 HUNYUAN_API_KEY 或 PDF_TRANSLATION_WORKER_URL。");
  }
  const engine = local ? "ollama" : "hunyuan";
  const endpoint = !local && process.env.PDF_TRANSLATION_WORKER_URL
    ? process.env.PDF_TRANSLATION_WORKER_URL
    : baseUrl;
  const fingerprint = `${engine}-academic-v1-${createHash("sha256").update(`${endpoint}|${model}`).digest("hex").slice(0, 12)}`;
  return { model, baseUrl, apiKey, fingerprint };
}

async function ensureLocalTranslator(): Promise<void> {
  const baseUrl = (process.env.OLLAMA_BASE_URL || "http://127.0.0.1:11434").replace(/\/$/, "");
  const ready = async () => {
    try {
      const response = await fetch(`${baseUrl}/api/tags`, { signal: AbortSignal.timeout(1500) });
      return response.ok;
    } catch { return false; }
  };
  if (await ready()) return;

  const root = process.cwd();
  const bundled = join(root, ".local-ollama", "Ollama.app", "Contents", "Resources", "ollama");
  const executable = existsSync(bundled) ? bundled : "ollama";
  const server = spawn(executable, ["serve"], {
    cwd: root,
    detached: true,
    env: { ...process.env, OLLAMA_HOST: baseUrl, OLLAMA_MODELS: join(root, ".local-ollama", "models") },
    stdio: "ignore",
  });
  // Missing local binaries surface as the actionable timeout error below
  // instead of becoming an unhandled child-process error.
  server.on("error", () => {});
  server.unref();
  for (let attempt = 0; attempt < 20; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 500));
    if (await ready()) return;
  }
  throw new Error("本地 Qwen 服务未启动。请运行 npm run translator:serve 后重试。");
}

async function assertChineseTranslation(bytes: Buffer): Promise<void> {
  const text = await extractPdfTextFromBuffer(Uint8Array.from(bytes).buffer);
  const han = text.match(/[\u3400-\u9fff]/g)?.length ?? 0;
  const latin = text.match(/[A-Za-z]/g)?.length ?? 0;
  if (han < 100 || han / Math.max(1, han + latin) < 0.12) {
    throw new Error("翻译器未返回有效中文译文。请检查所选模型和服务状态；旧译文未被覆盖。");
  }
}

export type TranslationStatus = {
  state: "idle" | "running" | "ready" | "error" | "cancelled";
  progress: number;
  stage: string;
  current: number | null;
  total: number | null;
  url: string | null;
  error: string | null;
  mode: TranslationMode | null;
  previewUrl: string | null;
  previewPages: number;
};

type PendingTranslation = { paperId: string; pdfSource: string; ownerId: string | null; job: TranslationStatus; mode: TranslationMode };
const jobStore = globalThis as typeof globalThis & {
  __paperlyTranslationJobs?: Map<string, TranslationStatus>;
  __paperlyTranslationQueue?: PendingTranslation[];
  __paperlyTranslationActive?: boolean;
  __paperlyTranslationActivePaperId?: string;
  __paperlyTranslationActiveJob?: TranslationStatus;
  __paperlyTranslationProcesses?: Map<string, ChildProcess>;
  __paperlyTranslationAbortControllers?: Map<string, AbortController>;
};
const jobs = jobStore.__paperlyTranslationJobs ??= new Map<string, TranslationStatus>();
const queue = jobStore.__paperlyTranslationQueue ??= [];
const processes = jobStore.__paperlyTranslationProcesses ??= new Map<string, ChildProcess>();
const abortControllers = jobStore.__paperlyTranslationAbortControllers ??= new Map<string, AbortController>();

function status(state: TranslationStatus["state"], mode: TranslationMode | null = null): TranslationStatus {
  return { state, progress: 0, stage: "", current: null, total: null, url: null, error: null, mode, previewUrl: null, previewPages: 0 };
}

function translationWasCancelled(paperId: string, job: TranslationStatus): boolean {
  return job.state === "cancelled" || jobs.get(paperId)?.state === "cancelled";
}

function runTranslator(paperId: string, input: string, outputDirectory: string, mode: TranslationMode, job: TranslationStatus, onProgress: (progress: { progress: number; stage: string; current: number | null; total: number | null }) => void): Promise<void> {
  const root = process.cwd();
  const python = join(root, ".venv-pdf2zh", "bin", "python");
  const wrapper = join(root, "scripts", "pdf2zh-local.py");
  const config = translationConfig(mode);
  return new Promise((resolve, reject) => {
    const service = mode === "local" ? `ollama:${config.model}` : "openai";
    const threads = process.env.PDF_TRANSLATION_THREADS || "1";
    const child = spawn(python, [wrapper, input, "-li", "en", "-lo", "zh", "-s", service, "-o", outputDirectory, "-t", threads, "--babeldoc"], {
      cwd: root,
      env: {
        ...process.env,
        PAPERLY_TRANSLATION_MODE: mode,
        PAPERLY_TRANSLATION_OUTPUT: join(outputDirectory, "paper-mono.pdf"),
        PAPERLY_TRANSLATION_PARTIAL_DIR: outputDirectory,
        PAPERLY_TRANSLATION_RUNTIME_HOME: join(root, ".local-pdf2zh", "runtime-home"),
        ...(mode === "local" ? { OLLAMA_HOST: config.baseUrl, OLLAMA_MODEL: config.model } : {}),
        ...(mode === "hunyuan" ? { OPENAI_API_KEY: config.apiKey, OPENAI_BASE_URL: config.baseUrl, OPENAI_MODEL: config.model } : {}),
        XDG_DATA_HOME: join(root, ".local-pdf2zh", "data"),
        XDG_CONFIG_HOME: join(root, ".local-pdf2zh", "config"),
        XDG_CACHE_HOME: join(root, ".local-pdf2zh", "cache"),
        ARGOS_CHUNK_TYPE: "MINISBD",
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    processes.set(paperId, child);
    let pending = "";
    let diagnosticTail = "";
    let reportedError = "";
    let previewUploads = Promise.resolve();
    child.stdout?.on("data", (chunk: Buffer) => {
      // Some pdf2zh translators print their actual provider error to stdout.
      // Keep only a short in-memory tail; do not forward verbose PDF logs.
      diagnosticTail = (diagnosticTail + chunk.toString()).slice(-4000);
    });
    child.stderr?.on("data", (chunk: Buffer) => {
      const text = chunk.toString();
      diagnosticTail = (diagnosticTail + text).slice(-4000);
      pending += text;
      const lines = pending.split(/\r?\n/);
      pending = lines.pop() ?? "";
      for (const line of lines) {
        const errorMarker = line.indexOf("PAPERLY_ERROR:");
        if (errorMarker >= 0) {
          reportedError = line.slice(errorMarker + "PAPERLY_ERROR:".length).trim();
        }
        const partMarker = line.indexOf("PAPERLY_PART:");
        if (partMarker >= 0) {
          try {
            const event = JSON.parse(line.slice(partMarker + "PAPERLY_PART:".length)) as { current?: number; total?: number; path?: string };
            if (mode === "local" && event.path && Number.isSafeInteger(event.current) && Number.isSafeInteger(event.total)) {
              const current = event.current!;
              const total = event.total!;
              const path = event.path;
              previewUploads = previewUploads.then(async () => {
                if (job.state !== "running") return;
                const bytes = await readFile(path);
                await uploadPaperFile(paperId, "translation-preview-local", bytes, "application/pdf");
                if (job.state !== "running" || current < job.previewPages) return;
                job.previewUrl = paperFileUrl(paperId, "translation-preview-local");
                job.previewPages = current;
                job.current = current;
                job.total = total;
                job.stage = "已生成可预览页面";
              }).catch(() => { /* A preview failure must not discard the final translation. */ });
            }
          } catch { /* Ignore malformed partial-preview events. */ }
        }
        const marker = line.indexOf("PAPERLY_PROGRESS:");
        if (marker < 0) continue;
        try {
          const event = JSON.parse(line.slice(marker + "PAPERLY_PROGRESS:".length));
          onProgress({ progress: Math.min(99, Math.max(0, Number(event.progress) || 0)), stage: String(event.stage || ""), current: event.current == null ? null : Number(event.current), total: event.total == null ? null : Number(event.total) });
        } catch { /* Ignore malformed progress, not the translation itself. */ }
      }
    });
    let killTimer: ReturnType<typeof setTimeout> | undefined;
    const maxRssMb = Number(process.env.PDF_TRANSLATION_MAX_RSS_MB || (process.env.NODE_ENV === "production" ? "320" : "0"));
    const maxContainerMb = Number(process.env.PDF_TRANSLATION_MAX_CONTAINER_MB || (process.env.NODE_ENV === "production" ? "430" : "0"));
    let checkingMemory = false;
    const memoryTimer = (maxRssMb > 0 || maxContainerMb > 0) && child.pid
      ? setInterval(async () => {
          if (checkingMemory) return;
          checkingMemory = true;
          try {
            const processStatus = await readFile(`/proc/${child.pid}/status`, "utf8");
            const rssKb = Number(processStatus.match(/^VmRSS:\s+(\d+)\s+kB$/m)?.[1] || 0);
            let containerBytes = 0;
            for (const path of ["/sys/fs/cgroup/memory.current", "/sys/fs/cgroup/memory/memory.usage_in_bytes"]) {
              try {
                containerBytes = Number((await readFile(path, "utf8")).trim()) || 0;
                if (containerBytes) break;
              } catch { /* Try the cgroup v1/v2 alternative. */ }
            }
            const processOverLimit = maxRssMb > 0 && rssKb > maxRssMb * 1024;
            const containerOverLimit = maxContainerMb > 0 && containerBytes > maxContainerMb * 1024 * 1024;
            if ((processOverLimit || containerOverLimit) && !reportedError) {
              reportedError = "当前 Render 512 MB 实例不足以处理这份 PDF；为避免网站重启，翻译已停止。请升级实例内存或改用独立翻译服务。";
              child.kill("SIGTERM");
              killTimer = setTimeout(() => child.kill("SIGKILL"), 5000);
            }
          } catch { /* /proc is Linux-only; Render provides it in production. */ }
          finally { checkingMemory = false; }
        }, 250)
      : undefined;
    const timeout = setTimeout(() => { child.kill("SIGTERM"); killTimer = setTimeout(() => child.kill("SIGKILL"), 5000); }, 30 * 60_000);
    child.on("error", (error) => {
      clearTimeout(timeout);
      clearTimeout(killTimer);
      clearInterval(memoryTimer);
      if (processes.get(paperId) === child) processes.delete(paperId);
      if ((error as NodeJS.ErrnoException).code === "ENOENT") {
        reject(new Error(mode === "hunyuan"
          ? "PDF 翻译运行时未安装；请重新部署服务以完成 Python 依赖安装。"
          : "本地翻译器未安装；请运行 sh scripts/setup-pdf-translator.sh"));
        return;
      }
      reject(error);
    });
    child.on("exit", async (code) => {
      clearTimeout(timeout);
      clearTimeout(killTimer);
      clearInterval(memoryTimer);
      if (processes.get(paperId) === child) processes.delete(paperId);
      await previewUploads;
      if (code === 0) resolve();
      else {
        const paperlyErrors = [...diagnosticTail.matchAll(/PAPERLY_ERROR:([^\r\n]+)/g)];
        const paperlyError = reportedError || paperlyErrors.at(-1)?.[1];
        reject(new Error(paperlyError || (code === null ? "PDF 翻译进程被中断" : `PDF 翻译失败（退出码 ${code}）`)));
      }
    });
  });
}

async function downloadPdf(response: Response, destination: string): Promise<void> {
  if (!response.body) throw new Error("PDF 响应内容为空");
  const file = await open(destination, "w");
  const reader = response.body.getReader();
  let received = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      received += value.byteLength;
      if (received > MAX_PDF_BYTES) throw new Error("PDF 超过 50 MB");
      await file.write(value);
    }
  } finally {
    await reader.cancel().catch(() => {});
    await file.close();
  }
}

async function runCloudTranslation(
  paperId: string,
  pdfSource: string,
  job: TranslationStatus,
): Promise<string> {
  const workerUrl = process.env.PDF_TRANSLATION_WORKER_URL?.replace(/\/$/, "");
  const workerSecret = process.env.PDF_TRANSLATION_WORKER_SECRET;
  if (!workerUrl || !workerSecret) throw new Error("Cloud Run 翻译服务配置不完整");

  job.stage = "提交到云端翻译服务";
  job.progress = 5;
  const sourceUrl = await readablePaperFileUrl(pdfSource, paperId);
  const destinationUrl = await signedPaperUploadUrl(paperId, "translation-hunyuan");
  const destinationPreviewUrl = await signedPaperUploadUrl(paperId, "translation-preview-hunyuan");
  const controller = new AbortController();
  abortControllers.set(paperId, controller);
  const response = await fetch(`${workerUrl}/translate`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${workerSecret}`,
      "content-type": "application/json",
      accept: "application/x-ndjson",
    },
    body: JSON.stringify({ sourceUrl, destinationUrl, destinationPreviewUrl }),
    signal: AbortSignal.any([controller.signal, AbortSignal.timeout(55 * 60_000)]),
  });
  if (response.ok && response.headers.get("content-type")?.includes("application/x-ndjson")) {
    if (!response.body) throw new Error("云端翻译服务未返回进度数据");
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let pending = "";
    let finished = false;
    const acceptLine = (line: string) => {
      if (!line.trim()) return;
      const event = JSON.parse(line) as { type?: string; page?: number; total?: number; error?: string };
      if (event.type === "error") throw new Error(event.error || "云端 PDF 翻译失败");
      if (event.type === "done") finished = true;
      if (event.type === "total" && Number.isSafeInteger(event.total) && event.total! > 0) {
        job.current = 0;
        job.total = event.total!;
        job.stage = "云端逐页翻译";
      }
      if (event.type === "page" && Number.isSafeInteger(event.page) && Number.isSafeInteger(event.total) && event.page! > 0 && event.total! >= event.page!) {
        job.current = event.page!;
        job.total = event.total!;
        job.progress = Math.min(95, 5 + Math.floor(event.page! / event.total! * 90));
        job.stage = "已翻译页面";
        job.previewUrl = paperFileUrl(paperId, "translation-preview-hunyuan");
        job.previewPages = event.page!;
      }
    };
    while (true) {
      let chunk: ReadableStreamReadResult<Uint8Array>;
      try {
        chunk = await reader.read();
      } catch {
        throw new Error("云端翻译连接中断；请查看 Cloud Run 日志");
      }
      const { value, done } = chunk;
      pending += decoder.decode(value, { stream: !done });
      const lines = pending.split("\n");
      pending = lines.pop() || "";
      for (const line of lines) acceptLine(line);
      if (done) break;
    }
    if (pending.trim()) acceptLine(pending);
    if (!finished) throw new Error("云端翻译连接提前中断；请查看 Cloud Run 日志");
  } else {
    const result = await response.json().catch(() => null) as { error?: string } | null;
    if (!response.ok) throw new Error(result?.error || `云端 PDF 翻译失败（HTTP ${response.status}）`);
  }
  job.stage = "云端翻译完成";
  job.progress = 99;
  return paperFileUrl(paperId, "translation-hunyuan");
}

async function saveTranslationResult(
  paperId: string,
  pdfSource: string,
  ownerId: string | null,
  mode: TranslationMode,
  url: string,
): Promise<void> {
  const completedAt = new Date().toISOString();
  const translationValues = (aiValues: Record<string, string | string[]>) => {
    const variants = validTranslationVariants(aiValues, pdfSource);
    variants[mode] = { mode, url, source: pdfSource, engine: translationConfig(mode).fingerprint, completedAt };
    return {
      ...aiValues,
      __translated_pdf_variants: encodeTranslationVariants(variants),
      __translated_pdf_selected_mode: mode,
      __translated_pdf_url: url,
      __translated_pdf_source: pdfSource,
      __translated_pdf_engine: translationConfig(mode).fingerprint,
      __translated_pdf_completed_at: completedAt,
      __translated_pdf_validation: "valid",
    };
  };
  if (ownerId) {
    const admin = getAdminClient();
    const { data: latestPaper, error: readError } = await admin.from(TABLES.papers)
      .select("ai_values,pdf_source")
      .eq("id", paperId).eq("owner_id", ownerId).maybeSingle();
    if (readError || !latestPaper || latestPaper.pdf_source !== pdfSource) throw new Error("论文已不存在或原文已更改");
    const { data: updated, error: updateError } = await admin.from(TABLES.papers)
      .update({ ai_values: translationValues(latestPaper.ai_values) })
      .eq("id", paperId).eq("owner_id", ownerId).eq("pdf_source", pdfSource).select("id").maybeSingle();
    if (updateError || !updated) throw new Error("无法保存译文");
  } else {
    const latestPaper = await getPaper(paperId);
    if (!latestPaper) throw new Error("论文已不存在");
    await updatePaper(paperId, { ai_values: translationValues(latestPaper.ai_values) });
  }
}

async function translatePdf(paperId: string, pdfSource: string, ownerId: string | null, job: TranslationStatus, mode: TranslationMode): Promise<string> {
  if (mode === "hunyuan" && process.env.PDF_TRANSLATION_WORKER_URL) {
    try {
      const url = await runCloudTranslation(paperId, pdfSource, job);
      await saveTranslationResult(paperId, pdfSource, ownerId, mode, url);
      return url;
    } finally {
      abortControllers.delete(paperId);
    }
  }
  if (mode === "local") {
    job.stage = "启动本地 Qwen";
    await ensureLocalTranslator();
    if (translationWasCancelled(paperId, job)) throw new Error("翻译已中止");
  }
  const directory = await mkdtemp(join(tmpdir(), "paperly-translation-"));
  try {
    job.stage = "下载原文";
    const response = await fetchPaperFile(pdfSource, { signal: AbortSignal.timeout(30_000) }, paperId);
    if (!response.ok || Number(response.headers.get("content-length") || 0) > MAX_PDF_BYTES) throw new Error("PDF 不可读取或超过 50 MB");
    const input = join(directory, "paper.pdf");
    await downloadPdf(response, input);
    if (translationWasCancelled(paperId, job)) throw new Error("翻译已中止");
    job.stage = "解析与翻译 PDF";
    await runTranslator(paperId, input, directory, mode, job, (progress) => Object.assign(job, progress));
    if (translationWasCancelled(paperId, job)) throw new Error("翻译已中止");
    job.stage = "保存译文";
    job.progress = 99;
    const translated = await readFile(join(directory, "paper-mono.pdf"));
    if (translated.byteLength > 100_000_000) throw new Error("译文 PDF 超过 100 MB");
    await assertChineseTranslation(translated);
    const url = await uploadPaperFile(paperId, mode === "local" ? "translation-local" : "translation-hunyuan", translated, "application/pdf");
    await saveTranslationResult(paperId, pdfSource, ownerId, mode, url);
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
      jobStore.__paperlyTranslationActivePaperId = pending.paperId;
      jobStore.__paperlyTranslationActiveJob = pending.job;
      pending.job.stage = "下载原文";
      try {
        const url = await translatePdf(pending.paperId, pending.pdfSource, pending.ownerId, pending.job, pending.mode ?? "local");
        if (pending.job.state !== "cancelled") Object.assign(pending.job, { state: "ready", progress: 100, stage: "已保存", url });
      } catch (error) {
        if (pending.job.state !== "cancelled") Object.assign(pending.job, { state: "error", error: error instanceof Error ? error.message : "PDF 翻译失败" });
      }
    }
  } finally {
    jobStore.__paperlyTranslationActivePaperId = undefined;
    jobStore.__paperlyTranslationActiveJob = undefined;
    jobStore.__paperlyTranslationActive = false;
    if (queue.length) void drainTranslationQueue();
  }
}

function ensureTranslationQueueIsDraining(): void {
  // `globalThis` keeps jobs alive across Next.js dev hot reloads. A reload can,
  // however, leave the old boolean lock behind after its async drain vanished.
  // Recover only when every running job is still queued and there is no child
  // process/network request that could represent real work.
  const onlyQueuedJobs = [...jobs.values()].every((job) => job.state !== "running" || job.stage === "排队中");
  if (
    jobStore.__paperlyTranslationActive
    && (!jobStore.__paperlyTranslationActiveJob || jobStore.__paperlyTranslationActiveJob.state !== "running")
    && processes.size === 0
    && abortControllers.size === 0
    && onlyQueuedJobs
  ) {
    jobStore.__paperlyTranslationActive = false;
  }
  void drainTranslationQueue();
}

export async function startTranslatePdfAction(paperId: string, options?: { mode?: TranslationMode }): Promise<TranslationStatus> {
  const configuredMode = process.env.PDF_TRANSLATION_MODE;
  const mode: TranslationMode = options?.mode
    ?? (configuredMode === "local" || configuredMode === "hunyuan"
      ? configuredMode
      : process.env.NODE_ENV === "production" ? "hunyuan" : "local");
  if (mode === "local" && process.env.NODE_ENV === "production") {
    throw new Error("线上环境暂不提供本地 Qwen 翻译，请使用混元 API 翻译。");
  }
  const ownerId = authEnabled() ? (await currentMember())?.id ?? null : null;
  if (authEnabled() && !ownerId) throw new Error("请先登录");
  const paper = await getPaper(paperId);
  if (!paper?.pdf_source) throw new Error("找不到论文 PDF");
  const variants = validTranslationVariants(paper.ai_values, paper.pdf_source);
  const cached = variants[mode];
  if (cached) {
    const encoded = encodeTranslationVariants(variants);
    if (paper.ai_values.__translated_pdf_variants !== encoded || paper.ai_values.__translated_pdf_selected_mode !== mode || paper.ai_values.__translated_pdf_url !== cached.url) {
      await updatePaper(paperId, { ai_values: {
        ...paper.ai_values,
        __translated_pdf_variants: encoded,
        __translated_pdf_selected_mode: mode,
        __translated_pdf_url: cached.url,
        __translated_pdf_source: cached.source,
        __translated_pdf_engine: cached.engine,
        __translated_pdf_completed_at: cached.completedAt,
        __translated_pdf_validation: "valid",
      } });
    }
    return { ...status("ready", mode), progress: 100, url: cached.url };
  }
  const existing = jobs.get(paperId);
  if (existing?.state === "running") {
    ensureTranslationQueueIsDraining();
    return { ...existing };
  }
  if (mode === "hunyuan") await consumeAiQuota();
  const job = status("running", mode);
  job.stage = "排队中";
  jobs.set(paperId, job);
  queue.push({ paperId, pdfSource: paper.pdf_source, ownerId, job, mode });
  ensureTranslationQueueIsDraining();
  return { ...job };
}

export async function getTranslatePdfStatusAction(paperId: string): Promise<TranslationStatus> {
  if (!(await getPaper(paperId))) throw new Error("找不到论文");
  return { ...(jobs.get(paperId) ?? status("idle")) };
}

export async function cancelTranslatePdfAction(paperId: string): Promise<TranslationStatus> {
  if (!(await getPaper(paperId))) throw new Error("找不到论文");
  const job = jobs.get(paperId);
  if (!job || job.state !== "running") return { ...(job ?? status("idle")) };

  for (let index = queue.length - 1; index >= 0; index -= 1) {
    if (queue[index]?.paperId === paperId) queue.splice(index, 1);
  }
  Object.assign(job, { state: "cancelled", stage: "已中止", error: null });
  abortControllers.get(paperId)?.abort(new Error("用户已中止翻译"));
  const child = processes.get(paperId);
  if (child) {
    child.kill("SIGTERM");
    setTimeout(() => { if (processes.get(paperId) === child) child.kill("SIGKILL"); }, 5000);
  }
  if (jobStore.__paperlyTranslationActive && !jobStore.__paperlyTranslationActiveJob && processes.size === 0 && abortControllers.size === 0) {
    jobStore.__paperlyTranslationActivePaperId = undefined;
    jobStore.__paperlyTranslationActive = false;
  }
  return { ...job };
}
