import { createServer } from "node:http";
import { createReadStream } from "node:fs";
import { mkdtemp, open, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn } from "node:child_process";
import { timingSafeEqual } from "node:crypto";

const PORT = Number(process.env.PORT || 8080);
const MAX_PDF_BYTES = 50_000_000;
const MAX_OUTPUT_BYTES = 100_000_000;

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

async function download(sourceUrl, destination) {
  const response = await fetch(sourceUrl, { redirect: "follow", signal: AbortSignal.timeout(60_000) });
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

function runTranslator(input, outputDirectory) {
  const python = join(process.cwd(), ".venv-pdf2zh", "bin", "python");
  const wrapper = join(process.cwd(), "scripts", "pdf2zh-local.py");
  const output = join(outputDirectory, "paper-mono.pdf");
  return new Promise((resolve, reject) => {
    const child = spawn(python, [wrapper, input, "-li", "en", "-lo", "zh", "-s", "openai", "-o", outputDirectory, "-t", process.env.PDF_TRANSLATION_THREADS || "1", "--babeldoc"], {
      env: {
        ...process.env,
        PAPERLY_TRANSLATION_MODE: "hunyuan",
        PAPERLY_TRANSLATION_OUTPUT: output,
        PAPERLY_TRANSLATION_RUNTIME_HOME: join(process.cwd(), ".local-pdf2zh", "runtime-home"),
        OPENAI_API_KEY: process.env.HUNYUAN_API_KEY,
        OPENAI_BASE_URL: process.env.HUNYUAN_BASE_URL || "https://tokenhub.tencentmaas.com/v1",
        OPENAI_MODEL: process.env.HUNYUAN_MODEL || "hy-mt2-pro",
        XDG_DATA_HOME: join(process.cwd(), ".local-pdf2zh", "data"),
        XDG_CONFIG_HOME: join(process.cwd(), ".local-pdf2zh", "config"),
        XDG_CACHE_HOME: join(process.cwd(), ".local-pdf2zh", "cache"),
        ARGOS_CHUNK_TYPE: "MINISBD",
      },
      stdio: ["ignore", "ignore", "pipe"],
    });
    let tail = "";
    child.stderr.on("data", (chunk) => { tail = (tail + chunk.toString()).slice(-6000); });
    let killTimer;
    const timeout = setTimeout(() => {
      child.kill("SIGTERM");
      killTimer = setTimeout(() => child.kill("SIGKILL"), 5000);
    }, 50 * 60_000);
    child.on("error", reject);
    child.on("exit", (code) => {
      clearTimeout(timeout);
      clearTimeout(killTimer);
      if (code === 0) resolve(output);
      else {
        const errors = [...tail.matchAll(/PAPERLY_ERROR:([^\r\n]+)/g)];
        reject(new Error(errors.at(-1)?.[1] || `PDF 翻译失败（退出码 ${code ?? "terminated"}）`));
      }
    });
  });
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

async function upload(destinationUrl, output) {
  const response = await fetch(destinationUrl, {
    method: "PUT",
    headers: { "content-type": "application/pdf" },
    body: createReadStream(output),
    duplex: "half",
    signal: AbortSignal.timeout(10 * 60_000),
  });
  if (!response.ok) throw new Error(`无法保存译文 PDF（HTTP ${response.status}）`);
}

async function translate(request, response) {
  if (!authorized(request)) return json(response, 401, { error: "Unauthorized" });
  if (!process.env.HUNYUAN_API_KEY) return json(response, 503, { error: "HUNYUAN_API_KEY 未配置" });
  const directory = await mkdtemp(join(tmpdir(), "paperly-worker-"));
  try {
    const body = await readJson(request);
    const sourceUrl = checkedHttpsUrl(body.sourceUrl, "sourceUrl");
    const destinationUrl = checkedHttpsUrl(body.destinationUrl, "destinationUrl");
    const input = join(directory, "paper.pdf");
    await download(sourceUrl, input);
    const output = await runTranslator(input, directory);
    await assertOutput(output);
    await upload(destinationUrl, output);
    json(response, 200, { ok: true });
  } catch (error) {
    console.error(error);
    json(response, 422, { error: error instanceof Error ? error.message : "PDF 翻译失败" });
  } finally {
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
