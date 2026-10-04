import { createServer } from "node:http";
import { createReadStream } from "node:fs";
import { mkdir, mkdtemp, open, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn } from "node:child_process";
import { timingSafeEqual } from "node:crypto";

const PORT = Number(process.env.PORT || 8080);
const MAX_PDF_BYTES = 50_000_000;
const MAX_OUTPUT_BYTES = 100_000_000;
const MAX_TRANSLATION_MS = 50 * 60_000;
const MEMORY_LIMIT_MB = Number(process.env.PDF_TRANSLATION_MEMORY_LIMIT_MB || 1850);

function json(response, status, body) {
  response.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  response.end(JSON.stringify(body));
}

function authorized(request) {
  const expected = process.env.TRANSLATION_WORKER_SECRET || "";
  const supplied = request.headers.authorization?.replace(/^Bearer\s+/i, "") || "";
  const left = Buffer.from(expected);
  const right = Buffer.from(supplied);
  return left.length > 0 && left.length === right.length && timingSafeEqual(left, right);
}

async function readJson(request) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > 64_000) throw new Error("请求内容过大");
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

function checkedHttpsUrl(value, label) {
  const url = new URL(String(value || ""));
  if (url.protocol !== "https:") throw new Error(`${label} 必须使用 HTTPS`);
  if (/^(localhost|127\.|0\.|10\.|192\.168\.|169\.254\.|\[?::1\]?$)/i.test(url.hostname)) {
    throw new Error(`${label} 地址不可用`);
  }
  return url.toString();
}

async function download(sourceUrl, destination, signal) {
  const response = await fetch(sourceUrl, { redirect: "follow", signal: AbortSignal.any([signal, AbortSignal.timeout(60_000)]) });
  if (!response.ok || !response.body) throw new Error(`无法下载原 PDF（HTTP ${response.status}）`);
  if (Number(response.headers.get("content-length") || 0) > MAX_PDF_BYTES) throw new Error("PDF 超过 50 MB");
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

async function containerMemoryMb() {
  try {
    return Math.round(Number((await readFile("/sys/fs/cgroup/memory.current", "utf8")).trim()) / 1024 / 1024);
  } catch {
    return null;
  }
}

function runProcess(command, args, { env = process.env, deadline, label, signal }) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { env, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    let stoppedForMemory = false;
    let peakMb = 0;
    let killTimer;
    const stop = () => {
      child.kill("SIGTERM");
      killTimer = setTimeout(() => child.kill("SIGKILL"), 5000);
    };
    const abort = () => stop();
    signal?.addEventListener("abort", abort, { once: true });
    const cleanup = () => {
      clearTimeout(timeout);
      clearTimeout(killTimer);
      clearInterval(memoryTimer);
      signal?.removeEventListener("abort", abort);
    };
    child.stdout.on("data", (chunk) => { stdout = (stdout + chunk.toString()).slice(-2000); });
    child.stderr.on("data", (chunk) => {
      stderr = (stderr + chunk.toString()).slice(-8000);
      for (const match of chunk.toString().matchAll(/PAPERLY_PROGRESS:(\{[^\n]+\})/g)) {
        try {
          const event = JSON.parse(match[1]);
          console.log(`${label}: ${event.progress}% ${event.stage}`);
        } catch { /* Ignore a partial progress line. */ }
      }
    });
    const remaining = Math.max(1, deadline - Date.now());
    const timeout = setTimeout(stop, remaining);
    const memoryTimer = setInterval(async () => {
      const usedMb = await containerMemoryMb();
      if (usedMb === null) return;
      peakMb = Math.max(peakMb, usedMb);
      if (MEMORY_LIMIT_MB > 0 && usedMb >= MEMORY_LIMIT_MB && !stoppedForMemory) {
        stoppedForMemory = true;
        console.error(`${label}: memory guard at ${usedMb} MiB`);
        stop();
      }
    }, 1000);
    child.on("error", (error) => {
      cleanup();
      reject(error);
    });
    child.on("close", (code) => {
      cleanup();
      console.log(`${label}: exit=${code ?? "signal"} peak_container_mb=${peakMb}`);
      if (signal?.aborted) return reject(new Error("翻译已中止"));
      if (stoppedForMemory) return reject(new Error(`翻译达到 Worker 内存安全上限（${MEMORY_LIMIT_MB} MiB），已停止；请查看 Cloud Run 内存日志`));
      if (Date.now() >= deadline) return reject(new Error("PDF 翻译超过 50 分钟，请缩短文档后重试"));
      if (code === 0) return resolve(stdout);
      const errors = [...stderr.matchAll(/PAPERLY_ERROR:([^\r\n]+)/g)];
      reject(new Error(errors.at(-1)?.[1] || `${label}失败（退出码 ${code ?? "terminated"}）`));
    });
  });
}

function translatorEnv(output) {
  return {
    ...process.env,
    PAPERLY_TRANSLATION_MODE: "hunyuan",
    PAPERLY_CLOUD_PAGE_WORKER: "1",
    PAPERLY_TRANSLATION_OUTPUT: output,
    PAPERLY_TRANSLATION_RUNTIME_HOME: join(process.cwd(), ".local-pdf2zh", "runtime-home"),
    OPENAI_API_KEY: process.env.HUNYUAN_API_KEY,
    OPENAI_BASE_URL: process.env.HUNYUAN_BASE_URL || "https://tokenhub.tencentmaas.com/v1",
    OPENAI_MODEL: process.env.HUNYUAN_MODEL || "hy-mt2-pro",
    XDG_DATA_HOME: join(process.cwd(), ".local-pdf2zh", "data"),
    XDG_CONFIG_HOME: join(process.cwd(), ".local-pdf2zh", "config"),
    XDG_CACHE_HOME: join(process.cwd(), ".local-pdf2zh", "cache"),
    ARGOS_CHUNK_TYPE: "MINISBD",
    OMP_NUM_THREADS: "1",
    OPENBLAS_NUM_THREADS: "1",
    MKL_NUM_THREADS: "1",
    MALLOC_ARENA_MAX: "2",
  };
}

async function runTranslator(input, outputDirectory, deadline, pageNumber, totalPages, signal) {
  const python = join(process.cwd(), ".venv-pdf2zh", "bin", "python");
  const wrapper = join(process.cwd(), "scripts", "pdf2zh-local.py");
  const output = join(outputDirectory, "paper-mono.pdf");
  await runProcess(python, [wrapper, input, "-li", "en", "-lo", "zh", "-s", "openai", "-o", outputDirectory, "-t", "1", "--babeldoc"], {
    env: translatorEnv(output), deadline, label: `page ${pageNumber}/${totalPages}`, signal,
  });
  return output;
}

async function translatePages(input, directory, signal, onPageComplete = () => {}, onTotal = () => {}) {
  const python = join(process.cwd(), ".venv-pdf2zh", "bin", "python");
  const helper = join(process.cwd(), "scripts", "pdf-page-ops.py");
  const translatedDirectory = join(directory, "translated-pages");
  await mkdir(translatedDirectory);
  const deadline = Date.now() + MAX_TRANSLATION_MS;
  const countText = await runProcess(python, [helper, "count", input], { deadline, label: "count PDF pages", signal });
  const count = Number(countText.trim());
  if (!Number.isSafeInteger(count) || count < 1) throw new Error("无法读取 PDF 页数");
  onTotal(count);
  const translatedPages = [];
  for (let page = 1; page <= count; page++) {
    signal.throwIfAborted();
    const pageDirectory = join(translatedDirectory, `page-${String(page).padStart(5, "0")}`);
    await mkdir(pageDirectory);
    const source = join(pageDirectory, "source.pdf");
    await runProcess(python, [helper, "extract", input, String(page), source], { deadline, label: `extract page ${page}/${count}`, signal });
    const output = await runTranslator(source, pageDirectory, deadline, page, count, signal);
    await rm(source);
    await runProcess(python, [helper, "compact", output], { deadline, label: `compact page ${page}/${count}`, signal });
    translatedPages.push(output);
    const preview = join(directory, `paper-preview-${String(page).padStart(5, "0")}.pdf`);
    await runProcess(python, [helper, "merge", preview, ...translatedPages], { deadline, label: `merge preview ${page}/${count}`, signal });
    console.log(`translated page ${page}/${count}`);
    await onPageComplete(page, count, preview);
  }
  const merged = join(directory, "paper-mono.pdf");
  await runProcess(python, [helper, "merge", merged, ...translatedPages], { deadline, label: "merge PDF", signal });
  return merged;
}

async function assertOutput(output) {
  const info = await stat(output);
  if (!info.size || info.size > MAX_OUTPUT_BYTES) throw new Error("译文 PDF 为空或超过 100 MB");
  await new Promise((resolve, reject) => {
    const child = spawn("pdftotext", [output, "-"], { stdio: ["ignore", "pipe", "ignore"] });
    let text = "";
    child.stdout.on("data", (chunk) => { if (text.length < 5_000_000) text += chunk.toString(); });
    child.on("error", reject);
    child.on("exit", (code) => {
      if (code !== 0) return reject(new Error("无法验证译文 PDF"));
      const han = text.match(/[\u3400-\u9fff]/g)?.length || 0;
      const latin = text.match(/[A-Za-z]/g)?.length || 0;
      if (han < 100 || han / Math.max(1, han + latin) < 0.12) return reject(new Error("翻译器未返回有效中文译文"));
      resolve();
    });
  });
}

async function upload(destinationUrl, output, signal) {
  const { size } = await stat(output);
  const response = await fetch(destinationUrl, {
    method: "PUT",
    headers: { "content-type": "application/pdf", "content-length": String(size) },
    body: createReadStream(output),
    duplex: "half",
    signal: AbortSignal.any([signal, AbortSignal.timeout(10 * 60_000)]),
  });
  if (!response.ok) throw new Error(`无法保存译文 PDF（HTTP ${response.status}）`);
}

async function translate(request, response) {
  if (!authorized(request)) return json(response, 401, { error: "Unauthorized" });
  if (!process.env.HUNYUAN_API_KEY) return json(response, 503, { error: "HUNYUAN_API_KEY 未配置" });
  const streaming = request.headers.accept?.includes("application/x-ndjson") || false;
  const sendEvent = (event) => {
    if (!streaming) return;
    if (!response.headersSent) {
      response.writeHead(200, { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store" });
    }
    response.write(`${JSON.stringify(event)}\n`);
  };
  const directory = await mkdtemp(join(tmpdir(), "paperly-worker-"));
  const controller = new AbortController();
  const abortIfDisconnected = () => {
    if (!response.writableEnded) controller.abort(new Error("客户端已中止翻译"));
  };
  request.on("aborted", abortIfDisconnected);
  response.on("close", abortIfDisconnected);
  try {
    const body = await readJson(request);
    const sourceUrl = checkedHttpsUrl(body.sourceUrl, "sourceUrl");
    const destinationUrl = checkedHttpsUrl(body.destinationUrl, "destinationUrl");
    const destinationPreviewUrl = checkedHttpsUrl(body.destinationPreviewUrl, "destinationPreviewUrl");
    sendEvent({ type: "started" });
    const input = join(directory, "paper.pdf");
    await download(sourceUrl, input, controller.signal);
    const output = await translatePages(
      input,
      directory,
      controller.signal,
      async (page, total, preview) => {
        await upload(destinationPreviewUrl, preview, controller.signal);
        sendEvent({ type: "page", page, total });
      },
      (total) => sendEvent({ type: "total", total }),
    );
    await assertOutput(output);
    await upload(destinationUrl, output, controller.signal);
    if (streaming) {
      sendEvent({ type: "done" });
      response.end();
    } else {
      json(response, 200, { ok: true });
    }
  } catch (error) {
    console.error(error);
    if (controller.signal.aborted && response.destroyed) return;
    const message = error instanceof Error ? error.message : "PDF 翻译失败";
    if (response.headersSent) {
      sendEvent({ type: "error", error: message });
      response.end();
    } else {
      json(response, 422, { error: message });
    }
  } finally {
    request.off("aborted", abortIfDisconnected);
    response.off("close", abortIfDisconnected);
    await rm(directory, { recursive: true, force: true });
  }
}

createServer((request, response) => {
  if (request.method === "GET" && request.url === "/health") return json(response, 200, { ok: true });
  if (request.method === "POST" && request.url === "/translate") {
    void translate(request, response);
    return;
  }
  json(response, 404, { error: "Not found" });
}).listen(PORT, "0.0.0.0", () => console.log(`Paperly PDF worker listening on ${PORT}`));
