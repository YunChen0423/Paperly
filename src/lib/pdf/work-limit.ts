import { readFileSync } from "node:fs";

// One shared gate per Node process, including separately bundled route modules.
// Buffer size is not the decoded PDF footprint: images, fonts and native tools
// can multiply it. Do not let cover generation race text/index extraction.
type Gate = { busy: boolean; waiting: (() => void)[] };
const store = globalThis as typeof globalThis & { __paperlyPdfGate?: Gate; __paperlyImportBusy?: boolean };
const gate = store.__paperlyPdfGate ??= { busy: false, waiting: [] };

/** Acquire before formData() so additional requests cannot each hold a 50MB PDF. */
export function tryImportSlot(): (() => void) | null {
  if (store.__paperlyImportBusy) return null;
  store.__paperlyImportBusy = true;
  return () => { store.__paperlyImportBusy = false; };
}

function memorySnapshot() {
  const { rss, heapUsed, external, arrayBuffers } = process.memoryUsage();
  const mb = (bytes: number) => Math.round(bytes / 1024 / 1024);
  let container: { containerMB?: number; limitMB?: number } = {};
  if (process.platform === "linux") {
    try {
      const current = Number(readFileSync("/sys/fs/cgroup/memory.current", "utf8").trim());
      const max = Number(readFileSync("/sys/fs/cgroup/memory.max", "utf8").trim());
      container = {
        ...(Number.isFinite(current) ? { containerMB: mb(current) } : {}),
        ...(Number.isFinite(max) ? { limitMB: mb(max) } : {}),
      };
    } catch { /* Other platforms/cgroup versions still have process memory metrics. */ }
  }
  return { rssMB: mb(rss), heapMB: mb(heapUsed), externalMB: mb(external), buffersMB: mb(arrayBuffers), ...container };
}

function releaseFor(label: string) {
  const started = Date.now();
  console.info("[Paperly PDF] start", { label, ...memorySnapshot() });
  let released = false;
  return () => {
    if (released) return;
    released = true;
    console.info("[Paperly PDF] end", { label, elapsedMs: Date.now() - started, ...memorySnapshot() });
    const next = gate.waiting.shift();
    if (next) next();
    else gate.busy = false;
  };
}

/** Background previews must decline before downloading the PDF, not queue buffers. */
export function tryPdfWork(label: string): (() => void) | null {
  if (gate.busy) return null;
  gate.busy = true;
  return releaseFor(label);
}

export async function withPdfWork<T>(label: string, work: () => Promise<T>): Promise<T> {
  let release = tryPdfWork(label);
  if (!release) {
    if (gate.waiting.length >= 4) throw new Error("PDF 处理任务较多，请稍后重试。");
    await new Promise<void>((resolve) => gate.waiting.push(resolve));
    release = releaseFor(label);
  }
  try { return await work(); }
  finally { release(); }
}
